describe("MUI peer dependency resolution", () => {
  it.each(["@mui/icons-material", "@mui/x-date-pickers"])(
    "%s can resolve the application's MUI material package",
    (consumer) => {
      const material = require.resolve("@mui/material", { paths: [require.resolve(consumer)] });
      expect(material).toBe(require.resolve("@mui/material"));
    }
  );
});