// Minimal ambient declarations so the package type-checks without
// react-native installed (it's an optional peer dependency).
declare module 'react-native' {
  export const NativeModules: any;
  export const Platform: { OS: string; select: (o: any) => any };
  export class NativeEventEmitter {
    constructor(module?: any);
    addListener(event: string, cb: (e: any) => void): { remove: () => void };
  }
}
