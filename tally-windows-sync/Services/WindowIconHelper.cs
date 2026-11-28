using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Imaging;

namespace TallySyncApp.Services
{
    /// <summary>
    /// Ensures WPF windows apply the multi-resolution SYN∞RA icon both in WPF Window.Icon
    /// and directly onto the native Win32 HWND (WM_SETICON ICON_BIG / ICON_SMALL) so the
    /// Windows Taskbar, Alt+Tab switcher, and title bar immediately show the crisp icon.
    /// </summary>
    public static class WindowIconHelper
    {
        private const uint WM_SETICON = 0x0080;
        private static readonly IntPtr ICON_SMALL = new(0);
        private static readonly IntPtr ICON_BIG = new(1);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        private static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

        public static void Apply(Window window)
        {
            if (window == null) return;

            ApplyWpfIcon(window);

            System.Drawing.Icon? bigIcon = null;
            System.Drawing.Icon? smallIcon = null;

            void ApplyNative()
            {
                try
                {
                    var hwnd = new WindowInteropHelper(window).Handle;
                    if (hwnd == IntPtr.Zero) return;

                    bigIcon ??= LoadNativeIcon(48);
                    smallIcon ??= LoadNativeIcon(16);

                    if (bigIcon != null)
                        SendMessage(hwnd, WM_SETICON, ICON_BIG, bigIcon.Handle);
                    if (smallIcon != null)
                        SendMessage(hwnd, WM_SETICON, ICON_SMALL, smallIcon.Handle);
                }
                catch
                {
                    // Best effort — WPF Window.Icon remains set.
                }
            }

            if (new WindowInteropHelper(window).Handle != IntPtr.Zero)
            {
                ApplyNative();
            }
            else
            {
                window.SourceInitialized += (_, _) => ApplyNative();
            }

            window.Closed += (_, _) =>
            {
                try { bigIcon?.Dispose(); } catch { }
                try { smallIcon?.Dispose(); } catch { }
                bigIcon = null;
                smallIcon = null;
            };
        }

        private static void ApplyWpfIcon(Window window)
        {
            try
            {
                using var stream = OpenIconStream();
                if (stream == null) return;

                var decoder = new IconBitmapDecoder(
                    stream,
                    BitmapCreateOptions.PreservePixelFormat,
                    BitmapCacheOption.OnLoad);

                var bestFrame = decoder.Frames
                    .OrderByDescending(f => f.PixelWidth == 48 ? 1000 : f.PixelWidth)
                    .FirstOrDefault();

                if (bestFrame != null)
                {
                    bestFrame.Freeze();
                    window.Icon = bestFrame;
                }
            }
            catch
            {
                // Ignore if WPF resource decoder fails; native Win32 icon fallback still runs.
            }
        }

        private static System.Drawing.Icon? LoadNativeIcon(int targetSize)
        {
            try
            {
                using var stream = OpenIconStream();
                if (stream != null)
                {
                    using var baseIcon = new System.Drawing.Icon(stream);
                    return new System.Drawing.Icon(baseIcon, new System.Drawing.Size(targetSize, targetSize));
                }
            }
            catch
            {
                // Fall back to exe associated icon below.
            }

            try
            {
                var exePath = Environment.ProcessPath;
                if (!string.IsNullOrWhiteSpace(exePath) && File.Exists(exePath))
                    return System.Drawing.Icon.ExtractAssociatedIcon(exePath);
            }
            catch
            {
                // Best effort.
            }

            return null;
        }

        private static Stream? OpenIconStream()
        {
            try
            {
                var resourceInfo = Application.GetResourceStream(new Uri("pack://application:,,,/app_icon.ico"));
                if (resourceInfo?.Stream != null)
                    return resourceInfo.Stream;
            }
            catch
            {
                // Fall through to disk candidates.
            }

            foreach (var candidate in new[]
                     {
                         Path.Combine(AppContext.BaseDirectory, "app_icon.ico"),
                         Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app_icon.ico"),
                     })
            {
                try
                {
                    if (File.Exists(candidate))
                        return File.OpenRead(candidate);
                }
                catch
                {
                    // Try next candidate.
                }
            }

            return null;
        }
    }
}
