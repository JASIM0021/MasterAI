

import { decode, encode } from 'base-64';

if (!global.btoa) {
  global.btoa = encode;
}

if (!global.atob) {
  global.atob = decode;
}
import { ActivityIndicator, LogBox, SafeAreaView, useColorScheme, Platform, View } from 'react-native';
import { SystemBars } from 'react-native-edge-to-edge';
import { Provider as PaperProvider } from 'react-native-paper';
import React, { useContext, useEffect, useState } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import AuthNavigation from './app/Navigations/AuthNavigation.js';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';
import store from './app/features/Store.js';

import { useDispatch } from 'react-redux';
import { darkTheme, lightTheme } from './app/themes/index.js';

import mobileAds, { AdsConsent } from 'react-native-google-mobile-ads';
import BottomTabs from './app/screens/Tabs/bottomTabs.jsx';
// import useCodePush from './app/CodePush/useCodePush.js';

// Import authentication components
import AuthInitializer from './app/Components/auth/AuthInitializer.jsx';
import { RNPushService, registerNotificationCategories } from './app/service/notificationService.js';
import * as Notifications from 'expo-notifications';
import { navigationRef } from './app/navigation/navigationRef.js';

// Import app open ad service
import { getAppOpenAdService } from './app/service/appOpenAdService.js';
import { setAdRequestsAllowed } from './app/service/adMobRuntime.js';

// Show notifications when app is foregrounded
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

// Import auth debug utility in development
if (__DEV__) {
  require('./app/utils/authDebug.js');
}

LogBox.ignoreAllLogs();

//-------------------------------------//
export default function App() {
  const [adsReady, setAdsReady] = useState(Platform.OS === 'web');
  const [user, setUser] = useState(null);
  const [loader, setLoader] = useState(false);
  const [token, setToken] = useState('');
  const colorScheme = useColorScheme();

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;

    let mounted = true;
    const initializeAds = async () => {
      let consentInfo;

      try {
        consentInfo = await AdsConsent.gatherConsent();
      } catch (consentError) {
        console.warn('[AdMob] Consent update failed:', consentError?.message || consentError);
        try {
          // UMP can still retain permission from an earlier successful session.
          consentInfo = await AdsConsent.getConsentInfo();
        } catch (statusError) {
          console.warn('[AdMob] Could not read consent status:', statusError?.message || statusError);
        }
      }

      if (consentInfo?.canRequestAds) {
        try {
          await mobileAds().initialize();
          setAdRequestsAllowed(true);
          getAppOpenAdService().initAsync();
          console.log('[AdMob] Initialized; ads may be requested.');
        } catch (error) {
          console.warn('[AdMob] Initialization failed:', error?.message || error);
        }
      } else {
        setAdRequestsAllowed(false);
        console.info('[AdMob] Ads are not requested because consent is unavailable.');
      }

      if (mounted) setAdsReady(true);
    };

    initializeAds();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    // Register notification categories (action buttons) before any notification fires
    registerNotificationCategories();
    RNPushService.initialize();

    // Handle taps on notification action buttons
    const responseSub = Notifications.addNotificationResponseReceivedListener(response => {
      const { actionIdentifier, notification } = response;
      const data = notification.request.content.data || {};
      const { type, postId, deepLink } = data;

      if (type === 'post_approval') {
        if (actionIdentifier === 'approve_and_share') {
          if (navigationRef?.current?.isReady()) {
            navigationRef.current.navigate('ApprovePost', { postId, autoApprove: true });
          }
        } else if (actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
          if (navigationRef?.current?.isReady()) {
            navigationRef.current.navigate('ApprovePost', { postId });
          }
        }
        // 'dismiss' — notification already dismissed, no navigation needed
      }
    });

    return () => {
      RNPushService.unsubscribe();
      responseSub.remove();
    };
  }, []);

  if (!adsReady) {
    return (
      <SafeAreaProvider>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' }}>
          <ActivityIndicator size="large" color="#007AFF" />
        </View>
      </SafeAreaProvider>
    );
  }

  const theme = colorScheme === 'dark' ? darkTheme : lightTheme;
  return (
    // <GestureHandlerRootView style={{ flex: 1 }}>

    <Provider store={store}>
      <PaperProvider theme={lightTheme}>
        <SafeAreaProvider>
          <AuthInitializer>
            <SystemBars style={colorScheme === 'dark' ? 'light' : 'dark'} />
            <NavigationContainer ref={navigationRef}>
              {/* <AuthNavigation />
              progress || syncMessage ? (
              <CodePushLoading progress={progress} subHeader={syncMessage} />
              ) : ( */}
              <BottomTabs />
              
            </NavigationContainer>
          </AuthInitializer>
        </SafeAreaProvider>
      </PaperProvider>
    </Provider>

    // </GestureHandlerRootView>
  );
}
