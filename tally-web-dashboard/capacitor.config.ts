import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
    appId: 'com.syncoraa.app',
    appName: 'SYNCORA',
    webDir: 'dist',
    server: {
        androidScheme: 'https'
    },
    plugins: {
        SplashScreen: {
            launchShowDuration: 1500,
            launchAutoHide: false,
            launchFadeOutDuration: 240,
            backgroundColor: '#FFFFFF',
            androidSplashResourceName: 'syncora_splash_background',
            androidScaleType: 'CENTER_CROP',
            showSpinner: false,
        },
        StatusBar: {
            style: 'DEFAULT',
            backgroundColor: '#FFFFFF'
        },
        Keyboard: {
            resize: 'body',
            style: 'DARK',
            resizeOnFullScreen: true
        }
    },
    android: {
        allowMixedContent: false,
        backgroundColor: '#FFFFFF'
    }
};

export default config;
