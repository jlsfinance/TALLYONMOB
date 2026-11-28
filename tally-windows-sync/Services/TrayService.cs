using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Hardcodet.Wpf.TaskbarNotification;

// Tray/notification code is only ever reachable on Windows.
#pragma warning disable CA1416

namespace TallySyncApp.Services
{
    /// <summary>
    /// Callbacks the tray menu needs from the application. All are optional; anything left
    /// null becomes a no-op so <see cref="TrayService"/> can be constructed before the main
    /// window exists.
    /// </summary>
    public sealed class TrayOptions
    {
        /// <summary>Show / restore the main window (also bound to a double-click on the tray icon).</summary>
        public Action? ShowWindow { get; set; }

        /// <summary>Hide the main window to the tray.</summary>
        public Action? HideWindow { get; set; }

        /// <summary>Trigger an immediate sync.</summary>
        public Action? SyncNow { get; set; }

        /// <summary>Open the log folder in Explorer.</summary>
        public Action? OpenLogFolder { get; set; }

        /// <summary>Shut the application down.</summary>
        public Action? Exit { get; set; }

        /// <summary>First line of the tray tooltip. Defaults to "TallyLink".</summary>
        public string Tooltip { get; set; } = "TallyLink";

        /// <summary>Create the tray icon hidden (useful when starting minimized).</summary>
        public bool StartHidden { get; set; }
    }

    /// <summary>
    /// Owns the notification-area (system tray) icon for TallyLink.
    ///
    /// The icon is created from the <c>app_icon.ico</c> that ships next to the executable, so no
    /// icon resource has to be embedded in this file. This service never creates a WPF
    /// <see cref="Window"/> of its own - all window behaviour is supplied by the caller through
    /// <see cref="TrayOptions"/> (show/hide/sync/logs/exit), which keeps it independent of
    /// MainWindow and safe to unit-test.
    /// </summary>
    public sealed class TrayService : IDisposable
    {
        private TaskbarIcon? _icon;
        private System.Drawing.Icon? _nativeIcon;
        private MenuItem? _headerItem;
        private TrayOptions? _options;
        private string _statusText = "Starting";
        private bool _isConnected;
        private bool _disposed;
        private bool _windowVisible = true;

        /// <summary>True once the tray icon has been created.</summary>
        public bool IsInitialized => _icon is not null;

        /// <summary>The underlying Hardcodet tray icon (also exposed so callers can attach toasts).</summary>
        public TaskbarIcon? Icon => _icon;

        /// <summary>Current status text shown in the tooltip and the menu header.</summary>
        public string StatusText => _statusText;

        /// <summary>True when the app currently has a working cloud connection.</summary>
        public bool IsConnected => _isConnected;

        /// <summary>Current tooltip text of the tray icon.</summary>
        public string TooltipText => $"{_options?.Tooltip ?? "TallyLink"} — {_statusText}";

        /// <summary>Creates the tray icon with default (no-op) callbacks.</summary>
        public void Initialize()
        {
            Initialize(new TrayOptions());
        }

        /// <summary>Creates the tray icon and wires the supplied menu callbacks.</summary>
        public void Initialize(TrayOptions options)
        {
            if (options is null)
                throw new ArgumentNullException(nameof(options));

            if (IsInitialized || _disposed)
                return;

            // TaskbarIcon needs an STA thread with a dispatcher; hop to the WPF dispatcher if needed.
            var dispatcher = Application.Current?.Dispatcher;
            if (dispatcher is not null && !dispatcher.CheckAccess())
            {
                dispatcher.Invoke(() => InitializeCore(options));
            }
            else
            {
                InitializeCore(options);
            }
        }

        /// <summary>Convenience overload taking the five menu callbacks directly.</summary>
        public void Initialize(Action? showWindow, Action? hideWindow, Action? syncNow,
                               Action? openLogFolder, Action? exit)
        {
            Initialize(new TrayOptions
            {
                ShowWindow = showWindow,
                HideWindow = hideWindow,
                SyncNow = syncNow,
                OpenLogFolder = openLogFolder,
                Exit = exit,
            });
        }

        private void InitializeCore(TrayOptions options)
        {
            if (IsInitialized || _disposed)
                return;

            _options = options;

            var icon = new TaskbarIcon();
            icon.ToolTipText = TooltipText;
            icon.ContextMenu = BuildMenu();

            _nativeIcon = LoadNativeIcon();
            if (_nativeIcon is not null)
            {
                icon.Icon = _nativeIcon;
            }
            else
            {
                var iconSource = LoadIconSource();
                if (iconSource is not null)
                {
                    icon.IconSource = iconSource;
                }
                else
                {
                    try { LoggingService.AppLogger.Warn("TrayService: failed to load tray icon from resource, disk, or process."); } catch { }
                }
            }

            icon.TrayMouseDoubleClick += OnTrayDoubleClick;
            icon.TrayLeftMouseDown += OnTrayLeftMouseDown;

            if (options.StartHidden)
                icon.Visibility = Visibility.Hidden;

            _icon = icon;
            _windowVisible = !options.StartHidden;

            // Let ToastService reuse this icon instead of creating one of its own.
            try
            {
                ToastService.Attach(icon);
            }
            catch
            {
                // Toast notifications are optional.
            }
        }

        private ContextMenu BuildMenu()
        {
            var menu = new ContextMenu();

            _headerItem = new MenuItem
            {
                Header = TooltipText,
                IsEnabled = false,
                FontWeight = FontWeights.Bold,
            };
            menu.Items.Add(_headerItem);

            menu.Items.Add(new Separator());

            menu.Items.Add(CreateItem("Open SYNCORA", ShowWindow));
            menu.Items.Add(CreateItem("Hide to Tray", HideWindow));
            menu.Items.Add(CreateItem("Sync Now", () => SafeInvoke(_options?.SyncNow)));
            menu.Items.Add(CreateItem("Open Log Folder", OpenLogFolder));

            menu.Items.Add(new Separator());
            menu.Items.Add(CreateItem("Quit SYNCORA", () => SafeInvoke(_options?.Exit)));

            menu.Opened += (_, _) =>
            {
                if (_headerItem != null) _headerItem.Header = TooltipText;
            };

            return menu;
        }

        private static MenuItem CreateItem(string header, Action action)
        {
            var item = new MenuItem { Header = header };
            item.Click += (_, _) => SafeInvoke(action);
            return item;
        }

        private static void SafeInvoke(Action? action)
        {
            try
            {
                action?.Invoke();
            }
            catch (Exception ex)
            {
                try
                {
                    LoggingService.AppLogger.Warn(ex, "Tray menu action failed");
                }
                catch
                {
                    // Never let a menu callback take the tray down.
                }
            }
        }

        /// <summary>Shows/restores the main window through the caller's callback.</summary>
        public void ShowWindow()
        {
            _windowVisible = true;
            SafeInvoke(_options?.ShowWindow);
        }

        /// <summary>Hides the main window through the caller's callback.</summary>
        public void HideWindow()
        {
            _windowVisible = false;
            SafeInvoke(_options?.HideWindow);
        }

        /// <summary>Opens the NLog log directory in Explorer.</summary>
        public void OpenLogFolder()
        {
            if (_options?.OpenLogFolder is not null)
            {
                SafeInvoke(_options.OpenLogFolder);
                return;
            }

            var folder = LoggingService.LogDirectory;

            try
            {
                Directory.CreateDirectory(folder);
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
                {
                    FileName = "explorer.exe",
                    Arguments = folder,
                    UseShellExecute = true,
                });
            }
            catch
            {
                // Explorer may be unavailable - the caller's callback still ran.
            }
        }

        /// <summary>
        /// Updates the status shown in the tooltip, the context menu header and the tray icon.
        /// </summary>
        public void SetStatus(string stateText, bool isConnected)
        {
            _statusText = string.IsNullOrWhiteSpace(stateText) ? "Idle" : stateText.Trim();
            _isConnected = isConnected;

            RunOnDispatcher(() =>
            {
                if (_icon is null)
                    return;

                _icon.ToolTipText = TooltipText;
                if (_headerItem is not null)
                    _headerItem.Header = TooltipText;
            });
        }

        /// <summary>Shows a tray balloon through the icon this service owns.</summary>
        public void ShowBalloon(string title, string message)
        {
            ShowBalloon(title, message, isError: false);
        }

        /// <summary>Shows a tray balloon (error variant) through the icon this service owns.</summary>
        public void ShowBalloon(string title, string message, bool isError)
        {
            if (_disposed)
                return;

            RunOnDispatcher(() => ToastService.Show(title, message, isError));
        }

        /// <summary>Makes sure the tray icon is visible.</summary>
        public void ShowTrayIcon()
        {
            RunOnDispatcher(() =>
            {
                if (_icon is not null)
                    _icon.Visibility = Visibility.Visible;
            });
        }

        /// <summary>Hides the tray icon (the icon is re-created by <see cref="Initialize"/>).</summary>
        public void HideTrayIcon()
        {
            RunOnDispatcher(() =>
            {
                if (_icon is not null)
                    _icon.Visibility = Visibility.Hidden;
            });
        }

        /// <summary>Shows the tray icon when the main window is hidden, and vice versa.</summary>
        public void SyncVisibilityWithWindow(bool windowVisible)
        {
            _windowVisible = windowVisible;
        }

        private void OnTrayDoubleClick(object sender, RoutedEventArgs e)
        {
            ShowWindow();
        }

        private void OnTrayLeftMouseDown(object sender, RoutedEventArgs e)
        {
            // Single left click also restores the window when it is hidden.
            if (!_windowVisible)
                ShowWindow();
        }

        private void RunOnDispatcher(Action action)
        {
            try
            {
                var dispatcher = _icon?.Dispatcher ?? Application.Current?.Dispatcher;
                if (dispatcher is not null && !dispatcher.CheckAccess())
                {
                    dispatcher.BeginInvoke(action);
                    return;
                }

                action();
            }
            catch
            {
                // Tray UI updates must never throw into the caller.
            }
        }

        /// <summary>Releases the tray icon and detaches the toast service.</summary>
        public void Dispose()
        {
            if (_disposed)
                return;

            _disposed = true;

            try
            {
                ToastService.Detach();
            }
            catch
            {
                // Ignore.
            }

            var icon = _icon;
            _icon = null;

            var nativeIcon = _nativeIcon;
            _nativeIcon = null;
            if (nativeIcon is not null)
            {
                try { nativeIcon.Dispose(); } catch { /* Ignore. */ }
            }

            if (icon is null)
                return;

            try
            {
                icon.TrayMouseDoubleClick -= OnTrayDoubleClick;
                icon.TrayLeftMouseDown -= OnTrayLeftMouseDown;
            }
            catch
            {
                // Ignore.
            }

            try
            {
                var dispatcher = icon.Dispatcher;
                if (dispatcher.CheckAccess())
                    icon.Dispose();
                else
                    dispatcher.BeginInvoke(icon.Dispose);
            }
            catch
            {
                // Best effort.
            }
        }

        #region Icon loading

        private const int IMAGE_ICON = 1;
        private const int LR_LOADFROMFILE = 0x00000010;

        [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "LoadImageW")]
        private static extern IntPtr LoadImageFromFile(IntPtr hInst, string lpszName, int uType,
                                                       int cxDesired, int cyDesired, int fuLoad);

        [DllImport("user32.dll", SetLastError = true, EntryPoint = "LoadImageW")]
        private static extern IntPtr LoadImageFromResource(IntPtr hInst, IntPtr lpszName, int uType,
                                                           int cxDesired, int cyDesired, int fuLoad);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool DestroyIcon(IntPtr hIcon);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string? lpModuleName);

        /// <summary>Finds app_icon.ico next to the executable, falling back to the project folder (dev layout).</summary>
        private static string? LocateIconFile()
        {
            var candidates = new System.Collections.Generic.List<string>
            {
                Path.Combine(AppContext.BaseDirectory, "app_icon.ico"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app_icon.ico"),
                Path.Combine(Environment.CurrentDirectory, "app_icon.ico"),
            };

            var directory = new DirectoryInfo(AppContext.BaseDirectory);
            for (var depth = 0; depth < 8 && directory is not null; depth++)
            {
                candidates.Add(Path.Combine(directory.FullName, "app_icon.ico"));
                directory = directory.Parent;
            }

            foreach (var candidate in candidates)
            {
                try
                {
                    if (File.Exists(candidate))
                        return candidate;
                }
                catch
                {
                    // Ignore inaccessible paths.
                }
            }

            return null;
        }

        /// <summary>
        /// Loads a crisp native System.Drawing.Icon for Hardcodet TaskbarIcon.Icon.
        /// Tries WPF packed resource first, then on-disk app_icon.ico, then exe resource.
        /// </summary>
        private static System.Drawing.Icon? LoadNativeIcon()
        {
            try
            {
                var resourceInfo = Application.GetResourceStream(new Uri("pack://application:,,,/app_icon.ico"));
                if (resourceInfo?.Stream is not null)
                {
                    using var stream = resourceInfo.Stream;
                    using var baseIcon = new System.Drawing.Icon(stream);
                    return new System.Drawing.Icon(baseIcon, new System.Drawing.Size(32, 32));
                }
            }
            catch
            {
                // Fall through to disk / exe lookup.
            }

            try
            {
                var iconPath = LocateIconFile();
                if (iconPath is not null)
                    return new System.Drawing.Icon(iconPath, new System.Drawing.Size(32, 32));
            }
            catch
            {
                // Fall through to exe icon extraction.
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

        /// <summary>
        /// Builds a WPF ImageSource fallback for the tray icon.
        /// </summary>
        private static ImageSource? LoadIconSource()
        {
            IntPtr hIcon = IntPtr.Zero;
            try
            {
                var iconPath = LocateIconFile();
                if (iconPath is not null)
                    hIcon = LoadImageFromFile(IntPtr.Zero, iconPath, IMAGE_ICON, 32, 32, LR_LOADFROMFILE);

                if (hIcon == IntPtr.Zero)
                {
                    // .NET Windows executables embed ApplicationIcon as IDI_APPLICATION (32512).
                    hIcon = LoadImageFromResource(GetModuleHandle(null), new IntPtr(32512), IMAGE_ICON, 32, 32, 0);
                }

                if (hIcon != IntPtr.Zero)
                {
                    var source = Imaging.CreateBitmapSourceFromHIcon(
                        hIcon, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions());
                    source.Freeze();
                    return source;
                }
            }
            catch
            {
                // Fall through to the WPF decoder.
            }
            finally
            {
                if (hIcon != IntPtr.Zero)
                {
                    try { DestroyIcon(hIcon); } catch { /* Ignore. */ }
                }
            }

            try
            {
                var iconPath = LocateIconFile();
                if (iconPath is not null)
                {
                    var bitmap = new BitmapImage();
                    bitmap.BeginInit();
                    bitmap.UriSource = new Uri(iconPath, UriKind.Absolute);
                    bitmap.CacheOption = BitmapCacheOption.OnLoad;
                    bitmap.EndInit();
                    bitmap.Freeze();
                    return bitmap;
                }
            }
            catch
            {
                // No icon available - TaskbarIcon still works, it just shows the default.
            }

            return null;
        }

        #endregion
    }
}
