export class MBeanDescriptor {
  constructor(raw) {
    Object.assign(this, MBeanDescriptor.parse(raw));
    this.raw = raw;
  }

  static parse(raw: string) {
    // A quoted ObjectName value may contain commas, equals signs and escaped quotes.
    const properties = /([^=,]+)=("(?:\\.|[^"\\])*"|[^,]*)/g;
    const attributes = Array.from(
      raw.matchAll(properties),
      ([, name, value]) => ({ name, value }),
    );
    const displayName = attributes
      .map(({ value }) => value)
      .join(' ')
      .trim();
    return { attributes, displayName };
  }
}
