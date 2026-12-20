import React from "react";
import { render } from "@testing-library/react-native";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Compile the real asset instead of the generic SVG Jest mock, which hides gradient warnings.
function compileAsset(source: string): React.ComponentType<{ color: string }> {
  const { transform } = require("@svgr/core");
  const { transformSync } = require("@babel/core");
  const jsx = transform.sync(source, {
    native: true,
    plugins: ["@svgr/plugin-svgo", "@svgr/plugin-jsx"]
  }, { componentName: "IntensityAsset" });
  const { code } = transformSync(jsx, {
    configFile: false,
    babelrc: false,
    plugins: ["@babel/plugin-transform-react-jsx", "@babel/plugin-transform-modules-commonjs"]
  });
  const module = { exports: {} as { default: React.ComponentType<{ color: string }> } };
  new Function("require", "module", "exports", code)(require, module, module.exports);
  return module.exports.default;
}

it("reproduces the warning for a currentColor gradient stop", () => {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const Asset = compileAsset('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="bad"><stop offset="0" stop-color="currentColor"/></linearGradient></defs><path stroke="url(#bad)" d="M0 0L24 24"/></svg>');
    const view = render(<Asset color="#000000" />);
    expect(warn.mock.calls.some(call => /not a valid color|not a valid offset/.test(String(call[0])))).toBe(true);
    view.unmount();
  } finally {
    warn.mockRestore();
  }
});

it("renders real intensity assets across repeated light/dark updates without invalid SVG warnings", () => {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  try {
    for (const name of ["socks", "utensils", "beer", "shirt", "mug", "bottle-wine", "dressshirt", "cooking-pot", "bottle-liquor", "jacket", "microwave", "clock"]) {
      const source = readFileSync(resolve(__dirname, `../../src/assets/img/intensities/${name}.svg`), "utf8");
      const Asset = compileAsset(source);
      const view = render(<Asset color="#000000" />);
      view.rerender(<Asset color="#ffffff" />);
      view.rerender(<Asset color="#000000" />);
      view.unmount();
    }
    expect(warn.mock.calls.filter(call => /not a valid color|not a valid offset/.test(String(call[0])))).toEqual([]);
  } finally {
    warn.mockRestore();
  }
});