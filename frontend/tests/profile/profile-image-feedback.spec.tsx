/** @jest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { SingleImageUploadField } from "../../src/components/SingleImageUploadField";
import { cropAndUpload } from "../../src/components/ImageUploadField";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("../../src/components/ImageUploadField", () => ({
  ACCEPTED_IMAGE_TYPES: "image/png",
  isSupportedImageFile: (file: File) => file.type === "image/png",
  cropAndUpload: jest.fn()
}));
jest.mock("../../src/components/ZoomableImage", () => ({ ZoomableImage: () => null }));
jest.mock("react-image-crop", () => ({
  __esModule: true,
  default: ({ children, onComplete }: { children: React.ReactNode; onComplete: (crop: object) => void }) => (
    <div>{children}<button onClick={() => onComplete({ x: 0, y: 0, width: 10, height: 10, unit: "px" })}>crop</button></div>
  )
}));

it("shows image selection and upload errors immediately above their actions", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  URL.createObjectURL = jest.fn(() => "blob:test");
  URL.revokeObjectURL = jest.fn();
  (cropAndUpload as jest.Mock).mockRejectedValueOnce(new Error("Upload failed"));
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<SingleImageUploadField alt="avatar" imageUrl={null} onImageChanged={jest.fn()} />));
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const select = (file: File) => act(() => {
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  select(new File(["bad"], "bad.txt", { type: "text/plain" }));
  let alert = container.querySelector('[role="alert"]')!;
  expect(alert.textContent).toContain("imageUpload.fileFormatError");
  expect(alert.nextElementSibling?.textContent).toContain("imageUpload.chooseImage");
  select(new File(["image"], "avatar.png", { type: "image/png" }));
  act(() => Array.from(container.querySelectorAll("button")).find(item => item.textContent === "crop")!.click());
  await act(async () => { Array.from(container.querySelectorAll("button")).find(item => item.textContent === "imageUpload.upload")!.click(); });
  alert = container.querySelector('[role="alert"]')!;
  expect(alert.textContent).toContain("Upload failed");
  expect(alert.nextElementSibling?.textContent).toContain("imageUpload.upload");
  act(() => root.unmount());
  container.remove();
});