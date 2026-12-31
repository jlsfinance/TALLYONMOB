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
                PhoneBox.Focus();
            };

            KeyDown += (_, e) =>
            {
                if (e.Key != Key.Enter) return;
                if (OtpPanel.Visibility == Visibility.Visible && OtpBox.IsKeyboardFocusWithin)
                    VerifyOtpButton_Click(this, new RoutedEventArgs());
                else if (PhoneBox.IsKeyboardFocusWithin)
                    SendOtpButton_Click(this, new RoutedEventArgs());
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
                using var timeout = new System.Threading.CancellationTokenSource(TimeSpan.FromMinutes(5));
                EventHandler cancel = (_, _) => timeout.Cancel();
                Closed += cancel;
                SendOtpButtonText.Text = "Approve Cloudflare Access in your browser…";
                try { await OracleAccess.EnsureLoginAsync(timeout.Token); }
                catch (OperationCanceledException)
                {
                    if (IsVisible) ShowError("Browser approval timed out. Select Send code to try again.");
                    return;
                }
                finally { Closed -= cancel; }
                if (!IsVisible) return;
                SendOtpButtonText.Text = "Sending…";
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
            SendOtpButton.IsEnabled = !loading;
            VerifyOtpButton.IsEnabled = !loading;
            SendOtpButtonText.Text = loading ? "Sending..." : "Send code via WhatsApp";
            VerifyOtpButtonText.Text = loading ? "Verifying..." : "Verify and sign in";
            UpdateResendButton();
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

    }
}
