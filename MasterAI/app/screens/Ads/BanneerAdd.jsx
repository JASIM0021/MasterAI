import { useRef } from 'react';
import { Platform, View } from 'react-native';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';
import { MCQ_BANNER_AD_UNIT, VOICE_BANNER_AD_UNIT } from '../../config/admobConfig';
import { canRequestAds } from '../../service/adMobRuntime';

const BannerTest = ({ bannerAdSize = BannerAdSize.ANCHORED_ADAPTIVE_BANNER, bottom, variant = 'mcq' }) => {
  const bannerRef = useRef();
  const adUnitId = variant === 'voice' ? VOICE_BANNER_AD_UNIT : MCQ_BANNER_AD_UNIT;

  if (!canRequestAds()) return null;

  return (
    <View
      style={{
        position: 'absolute',
        bottom: bottom ? bottom : 20,
        left: 0,
        right: 0,
      }}
    >
      <BannerAd
        ref={bannerRef}
        unitId={adUnitId}
        size={Platform.OS === 'web' ? 'ANCHORED_ADAPTIVE_BANNER' : bannerAdSize}
        onAdFailedToLoad={error => {
          console.warn(`[AdMob] Banner ${variant} load failed (${error?.code || 'unknown'}):`, error?.message || error);
        }}
        onPaid={event => {
          console.log(
            `Paid: ${event.value} ${event.currency} (precision ${event.precision})`,
          );
        }}
      />
    </View>
  );
};
const CollapsibleBannerTest = () => {
  if (!canRequestAds()) return null;
  return (
    <View>
      <BannerAd
        unitId={MCQ_BANNER_AD_UNIT}
        size={
          Platform.OS === 'web'
            ? 'ANCHORED_ADAPTIVE_BANNER'
            : BannerAdSize.ANCHORED_ADAPTIVE_BANNER
        }
        requestOptions={{
          networkExtras: {
            collapsible: 'top',
          },
        }}
      />
    </View>
  );
};

export default {
  CollapsibleBannerTest,
  BannerTest,
};
