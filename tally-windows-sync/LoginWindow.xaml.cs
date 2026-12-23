using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using TallySyncApp.Services;

namespace TallySyncApp
{
    public partial class LoginWindow : Window
    {
        private readonly AuthService _authService;
        private bool _isLoginMode = true;
        private bool _isPasswordVisible;
        private bool _syncingPassword;

        public bool LoginSuccessful { get; private set; }

        public LoginWindow(AuthService authService)
        {
            InitializeComponent();
            WindowIconHelper.Apply(this);
            _authService = authService;
            Closed += (_, _) => _pending?.Cancel();

            var ver = System.Reflection.Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "?";
            VersionText.Text = $"v{ver}";

            Loaded += (_, _) =>
            {
                UpdatePlaceholders();
                EmailBox.Focus();
            };

            KeyDown += (_, e) =>
            {
                if (e.Key == Key.Enter && LoginButton.IsEnabled)
                    LoginButton_Click(this, new RoutedEventArgs());
            };
        }

        private void TitleBar_MouseLeftButtonDown(object sender, MouseButtonEventArgs e)
        {
            if (e.ChangedButton == MouseButton.Left)
            {
                try { DragMove(); } catch { }
            }
        }

        private void MinimizeButton_Click(object sender, RoutedEventArgs e)
        {
            WindowState = WindowState.Minimized;
        }

        private void CloseButton_Click(object sender, RoutedEventArgs e)
        {
            LoginSuccessful = false;
            DialogResult = false;
            Close();
        }

        private void SignInTabButton_Click(object sender, RoutedEventArgs e) => SetMode(isLogin: true);

        private void SignUpTabButton_Click(object sender, RoutedEventArgs e) => SetMode(isLogin: false);

        private void InputField_Changed(object sender, TextChangedEventArgs e) => UpdatePlaceholders();

        private void PasswordBox_PasswordChanged(object sender, RoutedEventArgs e)
        {
            if (!_syncingPassword && _isPasswordVisible)
            {
                _syncingPassword = true;
                VisiblePasswordBox.Text = PasswordBox.Password;
                _syncingPassword = false;
            }
            UpdatePlaceholders();
        }

        private void VisiblePasswordBox_TextChanged(object sender, TextChangedEventArgs e)
        {
            if (!_syncingPassword && _isPasswordVisible)
            {
                _syncingPassword = true;
                PasswordBox.Password = VisiblePasswordBox.Text;
                _syncingPassword = false;
            }
            UpdatePlaceholders();
        }

        private void TogglePasswordButton_Click(object sender, RoutedEventArgs e)
        {
            _isPasswordVisible = !_isPasswordVisible;
            _syncingPassword = true;
            if (_isPasswordVisible)
            {
                VisiblePasswordBox.Text = PasswordBox.Password;
                PasswordBox.Visibility = Visibility.Collapsed;
                VisiblePasswordBox.Visibility = Visibility.Visible;
                TogglePasswordButton.Content = "Hide";
                VisiblePasswordBox.Focus();
                VisiblePasswordBox.CaretIndex = VisiblePasswordBox.Text.Length;
            }
            else
            {
                PasswordBox.Password = VisiblePasswordBox.Text;
                VisiblePasswordBox.Visibility = Visibility.Collapsed;
                PasswordBox.Visibility = Visibility.Visible;
                TogglePasswordButton.Content = "Show";
                PasswordBox.Focus();
            }
            _syncingPassword = false;
            UpdatePlaceholders();
        }

        private void UpdatePlaceholders()
        {
            FullNamePlaceholder.Visibility = string.IsNullOrEmpty(FullNameBox.Text) ? Visibility.Visible : Visibility.Collapsed;
            EmailPlaceholder.Visibility = string.IsNullOrEmpty(EmailBox.Text) ? Visibility.Visible : Visibility.Collapsed;
            var currentPassword = _isPasswordVisible ? VisiblePasswordBox.Text : PasswordBox.Password;
            PasswordPlaceholder.Visibility = string.IsNullOrEmpty(currentPassword) ? Visibility.Visible : Visibility.Collapsed;
        }

        private async void LoginButton_Click(object sender, RoutedEventArgs e)
        {
            var email = EmailBox.Text.Trim();
            var password = _isPasswordVisible ? VisiblePasswordBox.Text : PasswordBox.Password;
            var fullName = FullNameBox.Text.Trim();

            if (string.IsNullOrEmpty(email))
            {
                ShowError("Please enter your email address.");
                EmailBox.Focus();
                return;
            }

            if (string.IsNullOrEmpty(password))
            {
                ShowError("Please enter your password.");
                if (_isPasswordVisible) VisiblePasswordBox.Focus();
                else PasswordBox.Focus();
                return;
            }

            if (!_isLoginMode && string.IsNullOrEmpty(fullName))
            {
                ShowError("Please enter your full name.");
                FullNameBox.Focus();
                return;
            }

            SetLoading(true);
            HideError();

            try
            {
                Log("Email sign-in attempt");
                if (_isLoginMode)
                {
                    var (success, error) = await _authService.SignInAsync(email, password);

                    if (success)
                    {
                        CompleteLogin();
                    }
                    else
                    {
                        Log($"Login failed: {error}");
                        ShowError(error ?? "Sign in failed. Please check your email and password.");
                    }
                }
                else
                {
                    var (success, error) = await _authService.SignUpAsync(email, password, fullName);

                    if (success)
                    {
                        MessageBox.Show(
                            "Account created successfully!\n\nPlease check your email to verify your account, then sign in.",
                            "Account Created — SYNCORA",
                            MessageBoxButton.OK,
                            MessageBoxImage.Information);

                        SetMode(isLogin: true);
                        _syncingPassword = true;
                        PasswordBox.Password = string.Empty;
                        VisiblePasswordBox.Text = string.Empty;
                        _syncingPassword = false;
                        UpdatePlaceholders();
                    }
                    else
                    {
                        ShowError(error ?? "Could not create account. Please try again.");
                    }
                }
            }
            catch (Exception ex)
            {
                Log($"EXCEPTION: {ex.GetType().Name}: {ex.Message}");
                ShowError($"Connection error: {ex.Message}");
            }
            finally
            {
                SetLoading(false);
            }
        }

        private CancellationTokenSource? _pending;

        private void CompleteLogin()
        {
            if (!IsVisible) return;
            try
            {
                var session = _authService.CurrentSession!;
                App.GetSyncManager().GetApiClient().SetUserToken(session.AccessToken, session.UserId);
                LoginSuccessful = true;
                DialogResult = true;
            }
            catch (Exception ex)
            {
                Log($"Sync initialization failed: {ex.GetType().Name}");
                ShowError("Signed in, but the sync engine could not start. Restart Syncora or contact support.");
            }
        }

        private void Forgot_Click(object sender, RoutedEventArgs e)
        {
            try
            {
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(
                    "https://tallyonmob.com/auth/reset-password") { UseShellExecute = true });
            }
            catch { ShowError("Open tallyonmob.com/auth/reset-password in your browser."); }
        }

        private void Cancel_Click(object sender, RoutedEventArgs e) => _pending?.Cancel();
        private async void GoogleLoginButton_Click(object sender, RoutedEventArgs e) => await ProviderLogin(false);
        private async void WhatsApp_Click(object sender, RoutedEventArgs e) => await ProviderLogin(true);

        private async Task ProviderLogin(bool whatsapp)
        {
            if (_pending != null) return;
            using var pending = new CancellationTokenSource();
            _pending = pending;
            SetLoading(true);
            HideError();
            WaitingPanel.Visibility = Visibility.Visible;
            WaitingText.Text = whatsapp
                ? "Send the prefilled message from your linked WhatsApp number, then return here. An unlinked number creates a new account."
                : "Finish signing in with Google in your browser, then return here.";
            try
            {
                var result = whatsapp ? await _authService.SignInWithWhatsAppAsync(pending.Token)
                                      : await _authService.SignInWithGoogleAsync(pending.Token);
                if (result.Success) CompleteLogin();
                else if (!pending.IsCancellationRequested) ShowError(result.Error ?? "Please sign in again.");
            }
            finally
            {
                _pending = null;
                WaitingPanel.Visibility = Visibility.Collapsed;
                SetLoading(false);
            }
        }

        private void SetMode(bool isLogin)
        {
            _isLoginMode = isLogin;
            var activeShadow = new DropShadowEffect
            {
                BlurRadius = 4,
                ShadowDepth = 1,
                Direction = 270,
                Color = Color.FromRgb(0x0F, 0x17, 0x2A),
                Opacity = 0.06
            };

            if (_isLoginMode)
            {
                HeaderText.Text = "Sign in to SYNCORA";
                SubHeaderText.Text = "Sync TallyPrime seamlessly across your devices";
                ButtonText.Text = "Sign In";
                FullNamePanel.Visibility = Visibility.Collapsed;

                SignInTabButton.Background = Brushes.White;
                SignInTabButton.Foreground = new SolidColorBrush(Color.FromRgb(0x0F, 0x17, 0x2A));
                SignInTabButton.Effect = activeShadow;

                SignUpTabButton.Background = Brushes.Transparent;
                SignUpTabButton.Foreground = new SolidColorBrush(Color.FromRgb(0x64, 0x74, 0x8B));
                SignUpTabButton.Effect = null;
            }
            else
            {
                HeaderText.Text = "Create your SYNCORA ID";
                SubHeaderText.Text = "Get started with real-time Tally cloud sync";
                ButtonText.Text = "Create Account";
                FullNamePanel.Visibility = Visibility.Visible;

                SignUpTabButton.Background = Brushes.White;
                SignUpTabButton.Foreground = new SolidColorBrush(Color.FromRgb(0x0F, 0x17, 0x2A));
                SignUpTabButton.Effect = activeShadow;

                SignInTabButton.Background = Brushes.Transparent;
                SignInTabButton.Foreground = new SolidColorBrush(Color.FromRgb(0x64, 0x74, 0x8B));
                SignInTabButton.Effect = null;
            }

            HideError();
        }

        private static void Log(string message)
        {
            try { SyncLogger.Log($"[Login] {message}"); } catch { }
        }

        private void ShowError(string message)
        {
            ErrorText.Text = message;
            ErrorBorder.Visibility = Visibility.Visible;
        }

        private void HideError()
        {
            ErrorText.Text = string.Empty;
            ErrorBorder.Visibility = Visibility.Collapsed;
        }

        private void SetLoading(bool isLoading)
        {
            LoginButton.IsEnabled = !isLoading;
            GoogleLoginButton.IsEnabled = !isLoading;
            WhatsAppButton.IsEnabled = !isLoading;
            ForgotButton.IsEnabled = !isLoading;
            SignInTabButton.IsEnabled = !isLoading;
            SignUpTabButton.IsEnabled = !isLoading;
            LoadingSpinner.Visibility = isLoading ? Visibility.Visible : Visibility.Collapsed;
            ButtonText.Text = isLoading
                ? (_isLoginMode ? "Signing in..." : "Creating account...")
                : (_isLoginMode ? "Sign In" : "Create Account");
        }
    }
}
