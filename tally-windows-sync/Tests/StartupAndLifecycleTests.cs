using System;
using System.Collections.Generic;
using System.IO;
using TallySyncApp.Models;
using TallySyncApp.Services;

namespace TallySyncApp.Tests
{
    public class StartupAndLifecycleTests
    {
        private static string FindWindowsSyncRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null)
            {
                if (File.Exists(Path.Combine(dir.FullName, "TallySyncApp.csproj")))
                    return dir.FullName;
                dir = dir.Parent;
            }
            throw new DirectoryNotFoundException("Could not locate tally-windows-sync root directory.");
        }

        [Fact]
        public void CommandLineOptions_ParsesAutoStartAndPostInstallSwitches()
        {
            var auto = CommandLineOptions.Parse(new[] { @"C:\App\SyncoraConnector.exe", "/auto" });
            Assert.True(auto.IsAutoStart);
            Assert.False(auto.IsPostInstall);
            Assert.False(auto.IsNormalStart);

            var postInstall = CommandLineOptions.Parse(new[] { @"C:\App\SyncoraConnector.exe", "/installation@1" });
            Assert.False(postInstall.IsAutoStart);
            Assert.True(postInstall.IsPostInstall);

            var normal = CommandLineOptions.Parse(new[] { @"C:\App\SyncoraConnector.exe" });
            Assert.True(normal.IsNormalStart);
        }

        [Fact]
        public void SyncSettings_DefaultsStartWithWindowsToTrue()
        {
            var settings = new SyncSettings();
            Assert.True(settings.StartWithWindows);
        }

        [Fact]
        public void AppIcon_HasValidMultiResolutionIcoWithSmallAndLargeFrames()
        {
            var icoPath = Path.Combine(FindWindowsSyncRoot(), "app_icon.ico");
            Assert.True(File.Exists(icoPath), $"Missing {icoPath}");

            var bytes = File.ReadAllBytes(icoPath);
            Assert.True(bytes.Length > 64);
            Assert.Equal((ushort)0, BitConverter.ToUInt16(bytes, 0));
            Assert.Equal((ushort)1, BitConverter.ToUInt16(bytes, 2)); // type 1 = ICO

            int count = BitConverter.ToUInt16(bytes, 4);
            Assert.True(count >= 4, $"Expected at least 4 icon frames, found {count}");

            var sizes = new HashSet<int>();
            for (int i = 0; i < count; i++)
            {
                int offset = 6 + i * 16;
                int w = bytes[offset] == 0 ? 256 : bytes[offset];
                sizes.Add(w);
            }

            Assert.Contains(16, sizes);
            Assert.Contains(32, sizes);
            Assert.Contains(48, sizes);
            Assert.Contains(256, sizes);
        }

        [Fact]
        public void BrandLogoPng_ExistsAndIsValidPng()
        {
            var root = FindWindowsSyncRoot();
            foreach (var fileName in new[] { "syncora-connector.png", "syncora-wordmark.png" })
            {
                var pngPath = Path.Combine(root, fileName);
                Assert.True(File.Exists(pngPath), $"Missing {pngPath}");

                var bytes = File.ReadAllBytes(pngPath);
                Assert.True(bytes.Length > 1000);
                Assert.Equal(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }, bytes[..8]);
            }
        }
    }
}
