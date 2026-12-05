import { Stack } from 'expo-router'

// Expo Router 58 removed the navigator `initialRouteName` prop; the anchor keeps
// `welcome` below deep-linked setup screens so back navigation still lands there.
export const unstable_settings = {
  anchor: 'welcome'
}

export default function SetupLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        animationDuration: 200
      }}
    />
  )
}
