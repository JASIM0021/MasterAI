import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SCREEN_COMPONENT, SCREEN_NAME } from '../Constant';

const Stack = createNativeStackNavigator();

const ProfileNavigation = () => {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
      }}
    >
      <Stack.Screen
        name="UserProfileMain"
        component={SCREEN_COMPONENT.UserProfile}
      />
      <Stack.Screen
        name={SCREEN_NAME.CreditPurchase}
        component={SCREEN_COMPONENT.CreditPurchase}
      />
      <Stack.Screen
        name={SCREEN_NAME.MyVideos}
        component={SCREEN_COMPONENT.MyVideos}
      />
    </Stack.Navigator>
  );
};

export default ProfileNavigation;
