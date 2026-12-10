/**
 * Dynamic Expo config.
 *
 * `app.json` stays the source of truth for the app. Expo passes its resolved
 * values in as `config`; this file only adds the native build settings that
 * have to vary by EAS profile:
 *
 * - Release builds use R8 + resource shrinking to keep the APK small.
 * - `preview-arm64` ships only the arm64-v8a native libraries, which is what
 *   modern Android phones need. The regular `preview` profile stays universal
 *   so it can still be installed on an x86_64 emulator.
 *
 * `EAS_BUILD_PROFILE` is set by EAS for every cloud build. Local Expo commands
 * do not set it, so they keep the default (all architectures).
 */
const fs = require('fs');
const path = require('path');

const profile = process.env.EAS_BUILD_PROFILE;
const buildArchs = profile === 'preview-arm64' ? ['arm64-v8a'] : undefined;

// Android remote push is delivered through Firebase Cloud Messaging. Expo
// reads the client config from `expo.android.googleServicesFile`; keeping the
// reference conditional means local commands still work before the file is
// added, and the next EAS build picks it up automatically once it exists.
const googleServicesPath = path.join(__dirname, 'google-services.json');
const hasGoogleServices = fs.existsSync(googleServicesPath);
if (profile && !hasGoogleServices) {
  console.warn(
    '[app.config] google-services.json is missing — this Android build will not receive push notifications.',
  );
}

module.exports = ({ config }) => ({
  ...config,
  android: {
    ...(config.android ?? {}),
    ...(hasGoogleServices ? { googleServicesFile: './google-services.json' } : {}),
  },
  plugins: [
    ...(config.plugins ?? []),
    [
      'expo-build-properties',
      {
        android: {
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          // The app has no GIF or WebP artwork; dropping the decoders removes
          // ~0.8 MB of native libraries from the APK. JPEG/PNG still work.
          gifEnabled: false,
          webpEnabled: false,
          // Store the Hermes bundle deflated in the APK (6.4 MB -> ~2.6 MB).
          // The trade-off is a small amount of extra work at startup.
          enableBundleCompression: true,
          ...(buildArchs ? { buildArchs } : {}),
        },
      },
    ],
  ],
});
