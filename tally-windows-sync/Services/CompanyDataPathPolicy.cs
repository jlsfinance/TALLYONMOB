using System;
using System.IO;

namespace TallySyncApp.Services
{
    public enum DataPathDriveKind
    {
        Unknown = 0,
        LocalFixed = 1,
        RemovableUsb = 2,
        NetworkShare = 3,
    }

    public enum DataPathDecision
    {
        SamePath = 0,
        AdoptInitialOrLegacyPath = 1,
        AutoSwitchNewerOrEqualPath = 2,
        PromptOlderDataPath = 3,
    }

    public sealed record DataPathEvaluation(
        DataPathDecision Decision,
        string? PreviousPath,
        string NormalizedCurrentPath,
        DataPathDriveKind DriveKind,
        DateTime? CloudLatestVoucherDate,
        DateTime? TallyLatestVoucherDate,
        string Reason);

    public sealed record DataPathSwitchPrompt(
        string CompanyName,
        string TallyGuid,
        string PreviousPath,
        string NewPath,
        DataPathDriveKind DriveKind,
        DateTime? CloudLatestVoucherDate,
        DateTime? TallyLatestVoucherDate);

    /// <summary>
    /// Livekeeping-parity active folder path normalization, drive detection (fixed, USB/removable,
    /// UNC network share), legacy empty-path adoption, and safe older-backup switch policy.
    /// </summary>
    public static class CompanyDataPathPolicy
    {
        public static string NormalizeDataPath(string? path)
        {
            if (string.IsNullOrWhiteSpace(path))
                return string.Empty;

            var normalized = path.Trim().Replace('/', '\\');

            bool isUnc = normalized.StartsWith(@"\\", StringComparison.Ordinal);
            if (isUnc)
            {
                var rest = normalized.Substring(2);
                while (rest.Contains(@"\\", StringComparison.Ordinal))
                    rest = rest.Replace(@"\\", @"\", StringComparison.Ordinal);
                normalized = @"\\" + rest;
            }
            else
            {
                while (normalized.Contains(@"\\", StringComparison.Ordinal))
                    normalized = normalized.Replace(@"\\", @"\", StringComparison.Ordinal);
            }

            // Preserve drive root "C:\" / "E:\", trim trailing backslash on all deeper folders.
            if (normalized.Length > 3 || (isUnc && normalized.Length > 2))
                normalized = normalized.TrimEnd('\\');
            else if (!isUnc && normalized.Length == 2 && normalized[1] == ':')
                normalized += @"\";

            return normalized;
        }

        // Tally can report 10000 for a directory physically named 010000.
        // Use the numeric key only for comparison; keep the original spelling on disk.
        public static string CompanyNumberKey(string segment)
        {
            if (segment.Length == 0 || !System.Linq.Enumerable.All(segment, c => c >= '0' && c <= '9'))
                return segment;
            var key = segment.TrimStart('0');
            return key.Length == 0 ? "0" : key;
        }

        public static string BuildCompanyFolderPath(
            string? explicitDataPath,
            string? sysCurrentPath,
            string? varCurrentPath,
            string? companyNumber)
        {
            // ##SVCurrentPath reflects the active opened company folder whereas
            // $$SysInfo:CurrentPath often returns the static tally.ini default path.
            string? baseCandidate =
                !string.IsNullOrWhiteSpace(explicitDataPath) ? explicitDataPath :
                !string.IsNullOrWhiteSpace(varCurrentPath) ? varCurrentPath :
                !string.IsNullOrWhiteSpace(sysCurrentPath) ? sysCurrentPath :
                null;

            if (string.IsNullOrWhiteSpace(baseCandidate))
                return string.Empty;

            var normalizedBase = NormalizeDataPath(baseCandidate);
            var trimmedNumber = (companyNumber ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(trimmedNumber))
                return normalizedBase;

            var cleanSegment = trimmedNumber.Trim('\\', '/');
            if (string.IsNullOrWhiteSpace(cleanSegment))
                return normalizedBase;

            var lastSegment = normalizedBase.TrimEnd('\\');
            var lastSlash = lastSegment.LastIndexOf('\\');
            var tail = lastSlash >= 0 ? lastSegment.Substring(lastSlash + 1) : lastSegment;

            if (string.Equals(CompanyNumberKey(tail), CompanyNumberKey(cleanSegment), StringComparison.OrdinalIgnoreCase))
                return normalizedBase;

            var combined = normalizedBase.EndsWith(@"\", StringComparison.Ordinal)
                ? normalizedBase + cleanSegment
                : normalizedBase + @"\" + cleanSegment;

            return NormalizeDataPath(combined);
        }

        public static string ResolveBestCompanyFolderPath(
            string? osHandleFolderPath,
            string? explicitTdlPath,
            string? svCurrentPath,
            string? sysInfoCurrentPath,
            string? companyNumber)
        {
            if (!string.IsNullOrWhiteSpace(osHandleFolderPath))
                return NormalizeDataPath(osHandleFolderPath);

            return BuildCompanyFolderPath(explicitTdlPath, sysInfoCurrentPath, svCurrentPath, companyNumber);
        }

        public static DataPathDriveKind DetectDriveKind(
            string? path,
            Func<string, DriveType>? driveTypeResolver = null)
        {
            var normalized = NormalizeDataPath(path);
            if (string.IsNullOrEmpty(normalized))
                return DataPathDriveKind.Unknown;

            if (normalized.StartsWith(@"\\", StringComparison.Ordinal))
                return DataPathDriveKind.NetworkShare;

            if (normalized.Length >= 2 && char.IsLetter(normalized[0]) && normalized[1] == ':')
            {
                var root = normalized.Substring(0, 2) + @"\";
                try
                {
                    var driveType = driveTypeResolver != null
                        ? driveTypeResolver(root)
                        : new DriveInfo(root).DriveType;

                    return driveType switch
                    {
                        DriveType.Removable => DataPathDriveKind.RemovableUsb,
                        DriveType.Network => DataPathDriveKind.NetworkShare,
                        DriveType.Fixed => DataPathDriveKind.LocalFixed,
                        _ => DataPathDriveKind.Unknown,
                    };
                }
                catch
                {
                    return DataPathDriveKind.Unknown;
                }
            }

            return DataPathDriveKind.Unknown;
        }

        public static string FormatPathForDisplay(
            string? path,
            Func<string, DriveType>? driveTypeResolver = null)
        {
            var normalized = NormalizeDataPath(path);
            if (string.IsNullOrEmpty(normalized))
                return string.Empty;

            var kind = DetectDriveKind(normalized, driveTypeResolver);
            return kind switch
            {
                DataPathDriveKind.RemovableUsb => $"{normalized} (USB)",
                DataPathDriveKind.NetworkShare => $"{normalized} (Network)",
                _ => normalized,
            };
        }

        public static DataPathEvaluation EvaluatePathChange(
            string? savedActivePath,
            string? currentPath,
            DateTime? cloudLatestVoucherDate,
            DateTime? tallyLatestVoucherDate,
            Func<string, DriveType>? driveTypeResolver = null)
        {
            var normSaved = NormalizeDataPath(savedActivePath);
            var normCurrent = NormalizeDataPath(currentPath);
            var driveKind = DetectDriveKind(normCurrent, driveTypeResolver);

            if (string.IsNullOrEmpty(normCurrent))
            {
                return new DataPathEvaluation(
                    DataPathDecision.SamePath,
                    string.IsNullOrEmpty(normSaved) ? null : normSaved,
                    string.Empty,
                    driveKind,
                    cloudLatestVoucherDate,
                    tallyLatestVoucherDate,
                    "Tally did not report an active folder path; keeping existing mapping.");
            }

            if (string.IsNullOrEmpty(normSaved))
            {
                return new DataPathEvaluation(
                    DataPathDecision.AdoptInitialOrLegacyPath,
                    null,
                    normCurrent,
                    driveKind,
                    cloudLatestVoucherDate,
                    tallyLatestVoucherDate,
                    "Adopting real active folder path for existing or initial company mapping without re-sync.");
            }

            if (string.Equals(normSaved, normCurrent, StringComparison.OrdinalIgnoreCase))
            {
                return new DataPathEvaluation(
                    DataPathDecision.SamePath,
                    normSaved,
                    normCurrent,
                    driveKind,
                    cloudLatestVoucherDate,
                    tallyLatestVoucherDate,
                    "Active folder matches saved path.");
            }

            if (cloudLatestVoucherDate.HasValue &&
                tallyLatestVoucherDate.HasValue &&
                tallyLatestVoucherDate.Value.Date < cloudLatestVoucherDate.Value.Date)
            {
                return new DataPathEvaluation(
                    DataPathDecision.PromptOlderDataPath,
                    normSaved,
                    normCurrent,
                    driveKind,
                    cloudLatestVoucherDate,
                    tallyLatestVoucherDate,
                    $"Open copy's latest voucher ({tallyLatestVoucherDate:dd-MMM-yyyy}) is older than cloud ({cloudLatestVoucherDate:dd-MMM-yyyy}).");
            }

            if (cloudLatestVoucherDate.HasValue && !tallyLatestVoucherDate.HasValue)
            {
                return new DataPathEvaluation(
                    DataPathDecision.PromptOlderDataPath,
                    normSaved,
                    normCurrent,
                    driveKind,
                    cloudLatestVoucherDate,
                    tallyLatestVoucherDate,
                    $"Cloud has vouchers through {cloudLatestVoucherDate:dd-MMM-yyyy}, while the open folder reports no voucher date.");
            }

            return new DataPathEvaluation(
                DataPathDecision.AutoSwitchNewerOrEqualPath,
                normSaved,
                normCurrent,
                driveKind,
                cloudLatestVoucherDate,
                tallyLatestVoucherDate,
                "Open folder differs from previous active path and has newer or equal data.");
        }
    }
}
