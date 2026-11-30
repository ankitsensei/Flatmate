/// <reference types="nativewind/types" />

// `import '../global.css'` in the root layout: Metro's `withNativeWind`
// compiles that file into the web bundle, so TypeScript only needs to know
// the module exists.
declare module '*.css';
