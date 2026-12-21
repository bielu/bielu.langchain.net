// Chat models of provider packages. Each provider is a DLL of its own, linked against the core: on load it registers how
// to make its model, and a chain step that names the provider makes one with the options C# gave.

export type ProviderFactory = (options: any) => any;

const factories: { [name: string]: ProviderFactory } = {};

export function registerProvider(name: string, factory: ProviderFactory): void {
  factories[name] = factory;
}

export function providerModel(name: string, options: any): any {
  const factory = factories[name];
  if (!factory) throw new Error(`The provider ${name} is not loaded`);
  return factory(options);
}
