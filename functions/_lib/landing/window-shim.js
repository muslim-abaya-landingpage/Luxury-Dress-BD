// product-utils.js is a browser file that ends with (window). A plain object is enough for the catalog rules;
// product-rules.js removes it again right after loading, so nothing else in Functions sees a "window".
globalThis.window = {};
