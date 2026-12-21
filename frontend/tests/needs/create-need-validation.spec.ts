import { createNeedEditorValidationSchema, createNeedInitialValues, createNeedValidationSchema } from "../../src/features/needs/createNeed.validation";
import { createResourceInitialValues, createResourceValidationSchema } from "../../src/features/resources/createResource.validation";

describe("create form location defaults", () => {
  it("leaves new need and resource locations empty until a profile location is supplied", () => {
    expect(createNeedInitialValues).toMatchObject({ location: "", latitude: "", longitude: "" });
    expect(createResourceInitialValues).toMatchObject({ location: "", latitude: "", longitude: "" });
  });

  it("allows an optional empty resource location", async () => {
    await expect(createResourceValidationSchema.validateAt("location", createResourceInitialValues)).resolves.toBe("");
    await expect(createResourceValidationSchema.validateAt("latitude", createResourceInitialValues)).resolves.toBeNull();
    await expect(createResourceValidationSchema.validateAt("longitude", createResourceInitialValues)).resolves.toBeNull();
  });

  it("allows an optional empty need location and coordinates", async () => {
    await expect(createNeedValidationSchema.validateAt("location", createNeedInitialValues)).resolves.toBe("");
    await expect(createNeedValidationSchema.validateAt("latitude", createNeedInitialValues)).resolves.toBeNull();
    await expect(createNeedValidationSchema.validateAt("longitude", createNeedInitialValues)).resolves.toBeNull();
  });
});

describe("leg-up need token validation", () => {
  const values = {
    ...createNeedInitialValues,
    title: "Grocery pickup",
    location: "Tournai",
    intensity: "LEG_UP"
  };

  it.each([1, 5, 9, 10, 99, 100])("accepts %i tokens", async tokenAmount => {
    await expect(createNeedValidationSchema.validateAt("proposedTopesAmount", {
      ...values, proposedTopesAmount: tokenAmount
    })).resolves.toBe(tokenAmount);
  });

  it.each([-1, 0])("rejects %i tokens", async tokenAmount => {
    await expect(createNeedValidationSchema.validateAt("proposedTopesAmount", {
      ...values, proposedTopesAmount: tokenAmount
    })).rejects.toThrow();
  });
});

describe("Level 4 Topes upper bound", () => {
  it("keeps need and resource amounts capped at 20,000 Topes without checking intensity ranges", async () => {
    const levelFour = { ...createNeedInitialValues, title: "Need", intensity: "RARE_CONTRIBUTION" as const };
    await expect(createNeedValidationSchema.validateAt("proposedTopesAmount", { ...levelFour, proposedTopesAmount: 20000 })).resolves.toBe(20000);
    await expect(createNeedValidationSchema.validateAt("proposedTopesAmount", { ...levelFour, proposedTopesAmount: 20001 })).rejects.toThrow();

    await expect(createNeedValidationSchema.validateAt("proposedTopesAmount", {
      ...createNeedInitialValues, intensity: "LEG_UP", proposedTopesAmount: 100
    })).resolves.toBe(100);

    await expect(createResourceValidationSchema.validate({
      ...createResourceInitialValues,
      title: "Resource",
      campaignId: undefined,
      intensity: "leg_up",
      defaultTokenAmount: 100
    })).resolves.toMatchObject({ defaultTokenAmount: 100 });
    await expect(createResourceValidationSchema.validateAt("defaultTokenAmount", {
      ...createResourceInitialValues, defaultTokenAmount: 20001
    })).rejects.toThrow();
  });
});

describe("need editor saved image validation", () => {
  const savedImage = "file:///simulator/Library/Caches/ImagePicker/saved.jpg";
  // Formik converts empty strings to undefined before running Yup validation.
  const values = { ...createNeedInitialValues, title: "Updated need", imageUrls: [savedImage], campaignId: undefined };

  it("preserves saved device-local images when changing other need fields", async () => {
    await expect(createNeedEditorValidationSchema([savedImage]).validate(values)).resolves.toMatchObject({ title: values.title, imageUrls: [savedImage] });
  });

  it("still allows removing or replacing saved device-local images", async () => {
    const schema = createNeedEditorValidationSchema([savedImage]);
    for (const imageUrls of [[], ["https://example.com/replacement.jpg"]]) {
      await expect(schema.validate({ ...values, imageUrls })).resolves.toMatchObject({ imageUrls });
    }
  });

  it.each([{ savedImages: [] }, { savedImages: ["file:///different-image.jpg"] }])("rejects new device-local images with saved images $savedImages", async ({ savedImages }) => {
    await expect(createNeedEditorValidationSchema(savedImages).validate(values)).rejects.toThrow("Image must have a valid URL");
  });

  it("keeps create validation strict and other edit validation active", async () => {
    await expect(createNeedValidationSchema.validate(values)).rejects.toThrow();
    await expect(createNeedEditorValidationSchema([savedImage]).validate({ ...values, title: "" })).rejects.toThrow("Title is required");
  });
});