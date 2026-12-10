# FlatMate

A shared-household chore app built with Expo, React Native and Supabase.

## Run locally

```bash
npm install
npx expo start
```

Open the app in Expo Go, an Android emulator or an iOS simulator.

## Checks

```bash
npm run typecheck
npm run lint
npm test
```

## Builds

Android APKs are built with EAS:

```bash
npx eas-cli@latest build -p android --profile preview-arm64
```

See [`DEVELOPMENT.md`](./DEVELOPMENT.md) for database setup, push
notifications, release history and the design system.
