export const NativeModules: Record<string, any> = {};

export class NativeEventEmitter {
  addListener(_event: string, _handler: any) {
    return { remove: () => {} };
  }
}

export const Platform = {
  OS: 'web' as const,
  select: (specifics: Record<string, any>) => specifics.default ?? '',
};
