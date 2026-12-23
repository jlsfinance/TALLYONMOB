using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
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
        private bool _otpLoading;
        private int _resendCooldown;
        private readonly System.Windows.Threading.DispatcherTimer _resendTimer =
            new() { Interval = TimeSpan.FromSeconds(1) };

        public bool LoginSuccessful { get; private set; }

        public LoginWindow(AuthService authService)
        {
            InitializeComponent();
            WindowIconHelper.Apply(this);
            _authService = authService;

            var ver = System.Reflection.Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "?";
            VersionText.Text = $"v{ver}";

            _resendTimer.Tick += (_, _) =>
            {
                if (_resendCooldown > 0) _resendCooldown--;
                UpdateResendButton();
                if (_resendCooldown <= 0) _resendTimer.Stop();
            };
            OtpBox.TextChanged += (_, _) =>
            {
                DrawOtpProgress();
                OtpPlaceholder.Visibility = string.IsNullOrEmpty(OtpBox.Text) ? Visibility.Visible : Visibility.Collapsed;
            };

            Loaded += (_, _) =>
            {
                UpdatePlaceholders();
                PhoneBox.Focus();
            };

            KeyDown += (_, e) =>
            {
                if (e.Key != Key.Enter) return;
                if (OtpPanel.Visibility == Visibility.Visible && OtpBox.IsKeyboardFocusWithin)
                    VerifyOtpButton_Click(this, new RoutedEventArgs());
                else if (PhoneBox.IsKeyboardFocusWithin)
                    SendOtpButton_Click(this, new RoutedEventArgs());
                else if (EmailPanel.IsVisible && LoginButton.IsEnabled && !SwitchMethodButton.IsKeyboardFocusWithin)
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

        private void SwitchMethod_Click(object sender, RoutedEventArgs e)
        {
            bool email = EmailPanel.Visibility != Visibility.Visible;
            EmailPanel.Visibility = email ? Visibility.Visible : Visibility.Collapsed;
            WhatsAppPanel.Visibility = email ? Visibility.Collapsed : Visibility.Visible;
            MailIcon.Visibility = WhatsAppPanel.Visibility;
            ChatIcon.Visibility = EmailPanel.Visibility;
            SwitchText.Text = email ? "Continue with WhatsApp" : "Continue with email";
            HideError();
            if (email)
            {
                SetMode(_isLoginMode);
                if (_isLoginMode) EmailBox.Focus(); else FullNameBox.Focus();
            }
            else
            {
                UpdateWhatsAppHeading();
                if (OtpPanel.Visibility == Visibility.Visible) OtpBox.Focus(); else PhoneBox.Focus();
            }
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

        private void PhoneBox_TextChanged(object sender, TextChangedEventArgs e) =>
            PhonePlaceholder.Visibility = string.IsNullOrEmpty(PhoneBox.Text) ? Visibility.Visible : Visibility.Collapsed;

        private async void SendOtpButton_Click(object sender, RoutedEventArgs e) => await SendOtpAsync();

        private async void ResendOtpButton_Click(object sender, RoutedEventArgs e)
        {
            if (_resendCooldown > 0) return;
            await SendOtpAsync();
        }

        private async System.Threading.Tasks.Task SendOtpAsync()
        {
            if (_otpLoading) return;
            if (WhatsAppOtpLogin.NormalizeIndianMobile(PhoneBox.Text) == null)
            {
                ShowError("Enter a valid 10-digit mobile number.");
                PhoneBox.Focus();
                return;
            }
            SetOtpLoading(true);
            HideError();
            try
            {
                var (success, error) = await _authService.SendWhatsAppOtpAsync(PhoneBox.Text);
                if (success)
                {
                    var ten = WhatsAppOtpLogin.NormalizeIndianMobile(PhoneBox.Text)!;
                    OtpSentText.Text = $"Sent via WhatsApp to +91 ••••• ••{ten.Substring(7)}";
                    PhonePanel.Visibility = Visibility.Collapsed;
                    OtpPanel.Visibility = Visibility.Visible;
                    UpdateWhatsAppHeading();
                    OtpBox.Text = string.Empty;
                    _resendCooldown = 30;
                    UpdateResendButton();
                    _resendTimer.Start();
                    OtpBox.Focus();
                }
                else ShowError(error ?? "We could not send the code. Please try again.");
            }
            catch (Exception ex) { ShowError($"Connection error: {ex.Message}"); }
            finally { SetOtpLoading(false); }
        }

        private async void VerifyOtpButton_Click(object sender, RoutedEventArgs e)
        {
            if (_otpLoading) return;
            if (!WhatsAppOtpLogin.IsValidOtp(OtpBox.Text.Trim()))
            {
                ShowError("Enter the 6-digit verification code.");
                OtpBox.Focus();
                return;
            }
            SetOtpLoading(true);
            HideError();
            try
            {
                var (success, error, _) = await _authService.SignInWithWhatsAppOtpAsync(PhoneBox.Text, OtpBox.Text.Trim());
                if (success)
                {
                    Log("WhatsApp OTP login successful!");
                    AnimateOtpResult(true);
                    if (SystemParameters.ClientAreaAnimation) await System.Threading.Tasks.Task.Delay(640);
                    CompleteLogin();
                }
                else
                {
                    AnimateOtpResult(false);
                    ShowError(error ?? "Incorrect code. Please try again.");
                }
            }
            catch (Exception ex) { ShowError($"Connection error: {ex.Message}"); }
            finally { SetOtpLoading(false); }
        }

        private void DrawOtpProgress()
        {
            int count = OtpBox.Text.Length;
            double scale = .8 + count * .07;
            Play(TargetScale, ScaleTransform.ScaleXProperty, 240, scale);
            Play(TargetScale, ScaleTransform.ScaleYProperty, 240, scale);
            Play(AvatarPull, TranslateTransform.YProperty, 200, count * 8);
            Play(AvatarTilt, RotateTransform.AngleProperty, 160, 0);
            MoveBands(200, 150 + count * 8);
            Play(MissMark, OpacityProperty, 120, 0);
            Play(VerifiedPill, OpacityProperty, 120, 0);
        }

        private void AnimateOtpResult(bool accepted)
        {
            if (accepted)
            {
                MoveBands(400, 94, 107, 102);
                Play(AvatarPull, TranslateTransform.YProperty, 340, -120, -114);
                Play(VerifiedPill, OpacityProperty, 480, 0, 0, 1);
            }
            else
            {
                MoveBands(650, 94, 103, 202, 198);
                Play(AvatarPull, TranslateTransform.YProperty, 650, -112, -25, 55, 48);
                Play(AvatarTilt, RotateTransform.AngleProperty, 650, 64, -24, 0);
                Play(MissMark, OpacityProperty, 300, 0, 1);
            }
        }

        private void MoveBands(int ms, params double[] heights)
        {
            Play(SlingLeft, System.Windows.Shapes.Line.Y2Property, ms, heights);
            Play(SlingRight, System.Windows.Shapes.Line.Y2Property, ms, heights);
        }

        private static void Play(IAnimatable target, DependencyProperty property, int ms, params double[] values)
        {
            var animation = new DoubleAnimationUsingKeyFrames();
            for (int i = 0; i < values.Length; i++)
            {
                var time = TimeSpan.FromMilliseconds(SystemParameters.ClientAreaAnimation ? ms * (i + 1d) / values.Length : 0);
                animation.KeyFrames.Add(new SplineDoubleKeyFrame(values[i], KeyTime.FromTimeSpan(time), new KeySpline(.22, .6, .4, 1)));
            }
            target.BeginAnimation(property, animation);
        }

        private void UpdateWhatsAppHeading()
        {
            bool code = OtpPanel.Visibility == Visibility.Visible;
            HeaderText.Text = code ? "Enter your code" : "Welcome back";
            SubHeaderText.Text = code ? "Your 6-digit code is valid for 5 minutes." : "Sign in using your WhatsApp number.";
        }

        private void ChangeNumberButton_Click(object sender, RoutedEventArgs e)
        {
            PhonePanel.Visibility = Visibility.Visible;
            OtpPanel.Visibility = Visibility.Collapsed;
            UpdateWhatsAppHeading();
            OtpBox.Text = string.Empty;
            HideError();
            PhoneBox.Focus();
            PhoneBox.SelectAll();
        }

        private void UpdateResendButton()
        {
            ResendOtpButton.IsEnabled = _resendCooldown <= 0 && !_otpLoading;
            ResendOtpButton.Content = _resendCooldown > 0 ? $"Resend code ({_resendCooldown}s)" : "Resend code";
        }

        private void SetOtpLoading(bool loading)
        {
            _otpLoading = loading;
            ChangePhone.IsEnabled = !loading;
            OtpBox.IsReadOnly = loading;
            PhoneBox.IsReadOnly = loading;
            SwitchMethodButton.IsEnabled = !loading;
            SendOtpButton.IsEnabled = !loading;
            VerifyOtpButton.IsEnabled = !loading;
            SendOtpButtonText.Text = loading ? "Sending..." : "Send code via WhatsApp";
            VerifyOtpButtonText.Text = loading ? "Verifying..." : "Verify and sign in";
            UpdateResendButton();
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
                HeaderText.Text = "Welcome back";
                SubHeaderText.Text = "Sign in with your email and password.";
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
                HeaderText.Text = "Create your account";
                SubHeaderText.Text = "Set up your Syncora ID with email.";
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
            SwitchMethodButton.IsEnabled = !isLoading;
            LoginButton.IsEnabled = !isLoading;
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
