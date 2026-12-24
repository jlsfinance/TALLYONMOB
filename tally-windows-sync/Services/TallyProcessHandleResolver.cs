using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;

namespace TallySyncApp.Services
{
    /// <summary>
    /// Safely inspects local Tally process disk file handles (bounded to 1200ms, never blocks or throws)
    /// so open company folders on alternate drives (G:\, E:\ USB, UNC) are verified even when Tally's
    /// TDL ##SVCurrentPath still points to tally.ini's default data directory.
    /// </summary>
    public static class TallyProcessHandleResolver
    {
        private const int SystemExtendedHandleInformation = 64;
        private const uint STATUS_INFO_LENGTH_MISMATCH = 0xC0000004;
        private const uint PROCESS_DUP_HANDLE = 0x0040;
        private const uint DUPLICATE_SAME_ACCESS = 0x0002;
        private const uint FILE_TYPE_DISK = 0x0001;

        [StructLayout(LayoutKind.Sequential)]
        private struct SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX
        {
            public IntPtr Object;
            public UIntPtr UniqueProcessId;
            public UIntPtr HandleValue;
            public uint GrantedAccess;
            public ushort CreatorBackTraceIndex;
            public ushort ObjectTypeIndex;
            public uint HandleAttributes;
            public uint Reserved;
        }

        [DllImport("ntdll.dll")]
        private static extern uint NtQuerySystemInformation(
            int systemInformationClass,
            IntPtr systemInformation,
            int systemInformationLength,
            out int returnLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool DuplicateHandle(
            IntPtr hSourceProcessHandle,
            IntPtr hSourceHandle,
            IntPtr hTargetProcessHandle,
            out IntPtr lpTargetHandle,
            uint dwDesiredAccess,
            bool bInheritHandle,
            uint dwOptions);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll")]
        private static extern IntPtr GetCurrentProcess();

        [DllImport("kernel32.dll")]
        private static extern uint GetFileType(IntPtr hFile);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint GetFinalPathNameByHandle(
            IntPtr hFile,
            StringBuilder lpszFilePath,
            uint cchFilePath,
            uint dwFlags);

        public static bool IsLocalTallyHost(string? tallyHost)
        {
            if (string.IsNullOrWhiteSpace(tallyHost)) return true;
            var h = tallyHost.Trim();
            return string.Equals(h, "localhost", StringComparison.OrdinalIgnoreCase)
                || string.Equals(h, "127.0.0.1", StringComparison.OrdinalIgnoreCase)
                || string.Equals(h, "::1", StringComparison.OrdinalIgnoreCase)
                || string.Equals(h, ".", StringComparison.OrdinalIgnoreCase)
                || string.Equals(h, Environment.MachineName, StringComparison.OrdinalIgnoreCase);
        }

        public static Dictionary<string, string> DiscoverOpenCompanyFoldersByNumber(string? tallyHost = null)
        {
            if (!OperatingSystem.IsWindows() || !IsLocalTallyHost(tallyHost))
                return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            try
            {
                var task = Task.Run(() =>
                {
                    var pids = new HashSet<int>();
                    foreach (var procName in new[] { "tally", "tallyprime" })
                    {
                        try
                        {
                            foreach (var proc in Process.GetProcessesByName(procName))
                            {
                                using (proc)
                                {
                                    pids.Add(proc.Id);
                                }
                            }
                        }
                        catch
                        {
                            // Process enumeration is best-effort.
                        }
                    }

                    if (pids.Count == 0)
                        return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

                    var openFiles = EnumerateOpenDiskFilesForProcesses(pids);
                    return ExtractCompanyFoldersFromFilePaths(openFiles);
                });

                if (task.Wait(1200))
                    return task.Result;
            }
            catch
            {
                // Defensive: access denied or elevated Tally process -> fall back cleanly to TDL.
            }

            return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        }

        /// <summary>
        /// Maps Tally company numbers (4-6 digits) to their open folder paths from open .900/.tsf files.
        /// If the same company number is open from multiple distinct folders simultaneously, the ambiguous
        /// key is omitted rather than guessing.
        /// </summary>
        public static Dictionary<string, string> ExtractCompanyFoldersFromFilePaths(IEnumerable<string> filePaths)
        {
            var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var ambiguous = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (var raw in filePaths)
            {
                if (string.IsNullOrWhiteSpace(raw)) continue;

                var cleaned = StripDevicePrefix(raw.Trim()).Replace('/', '\\');
                var ext = Path.GetExtension(cleaned);
                if (!string.Equals(ext, ".900", StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(ext, ".tsf", StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                // Handle paths are always Windows paths, even on a non-Windows test host.
                var separator = cleaned.LastIndexOf('\\');
                if (separator <= 0) continue;
                var normalizedDir = CompanyDataPathPolicy.NormalizeDataPath(cleaned[..separator]);
                var folderName = normalizedDir[(normalizedDir.LastIndexOf('\\') + 1)..];
                if (!IsCompanyNumberSegment(folderName)) continue;

                folderName = CompanyDataPathPolicy.CompanyNumberKey(folderName);
                if (ambiguous.Contains(folderName))
                    continue;

                if (result.TryGetValue(folderName, out var existingDir))
                {
                    if (!string.Equals(existingDir, normalizedDir, StringComparison.OrdinalIgnoreCase))
                    {
                        result.Remove(folderName);
                        ambiguous.Add(folderName);
                    }
                }
                else
                {
                    result[folderName] = normalizedDir;
                }
            }

            return result;
        }

        private static bool IsCompanyNumberSegment(string? segment)
        {
            if (string.IsNullOrWhiteSpace(segment) || segment.Length < 4 || segment.Length > 6)
                return false;
            return segment.All(char.IsDigit);
        }

        private static string StripDevicePrefix(string path)
        {
            if (path.StartsWith(@"\\?\UNC\", StringComparison.OrdinalIgnoreCase))
                return @"\\" + path.Substring(8);
            if (path.StartsWith(@"\\?\", StringComparison.Ordinal))
                return path.Substring(4);
            return path;
        }

        private static List<string> EnumerateOpenDiskFilesForProcesses(HashSet<int> targetPids)
        {
            var results = new List<string>();
            var openedProcesses = new Dictionary<int, IntPtr>();
            IntPtr buffer = IntPtr.Zero;

            try
            {
                foreach (var pid in targetPids)
                {
                    var hProc = OpenProcess(PROCESS_DUP_HANDLE, false, pid);
                    if (hProc != IntPtr.Zero)
                        openedProcesses[pid] = hProc;
                }

                if (openedProcesses.Count == 0)
                    return results;

                int size = 1024 * 1024;
                while (true)
                {
                    buffer = Marshal.AllocHGlobal(size);
                    uint status = NtQuerySystemInformation(SystemExtendedHandleInformation, buffer, size, out int needed);
                    if (status == STATUS_INFO_LENGTH_MISMATCH)
                    {
                        Marshal.FreeHGlobal(buffer);
                        buffer = IntPtr.Zero;
                        size = Math.Max(size * 2, needed + 65536);
                        if (size > 64 * 1024 * 1024) return results;
                        continue;
                    }
                    if (status != 0) return results;
                    break;
                }

                long count = IntPtr.Size == 8 ? Marshal.ReadInt64(buffer) : Marshal.ReadInt32(buffer);
                IntPtr entryPtr = IntPtr.Add(buffer, IntPtr.Size * 2);
                int entrySize = Marshal.SizeOf<SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX>();
                IntPtr curProc = GetCurrentProcess();
                var sb = new StringBuilder(1024);

                for (long i = 0; i < count; i++)
                {
                    var entry = Marshal.PtrToStructure<SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX>(entryPtr);
                    entryPtr = IntPtr.Add(entryPtr, entrySize);

                    int pid = unchecked((int)entry.UniqueProcessId.ToUInt64());
                    if (!openedProcesses.TryGetValue(pid, out var hProc))
                        continue;

                    // Skip well-known synchronous named pipe/device access masks that can block GetFileType.
                    if (entry.GrantedAccess == 0x0012019F ||
                        entry.GrantedAccess == 0x001A019F ||
                        entry.GrantedAccess == 0x00120189)
                    {
                        continue;
                    }

                    IntPtr sourceHandle = unchecked((IntPtr)(long)entry.HandleValue.ToUInt64());
                    if (!DuplicateHandle(hProc, sourceHandle, curProc, out var dup, 0, false, DUPLICATE_SAME_ACCESS))
                        continue;

                    try
                    {
                        if (GetFileType(dup) != FILE_TYPE_DISK)
                            continue;

                        sb.Clear();
                        uint len = GetFinalPathNameByHandle(dup, sb, (uint)sb.Capacity, 0);
                        if (len > 0 && len < sb.Capacity)
                            results.Add(StripDevicePrefix(sb.ToString()));
                    }
                    finally
                    {
                        CloseHandle(dup);
                    }
                }
            }
            catch
            {
                // Ignore transient process exit / handle close races.
            }
            finally
            {
                if (buffer != IntPtr.Zero) Marshal.FreeHGlobal(buffer);
                foreach (var hProc in openedProcesses.Values)
                {
                    try { CloseHandle(hProc); } catch { }
                }
            }

            return results;
        }
    }
}
