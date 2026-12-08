/** @jest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useMutation, useQuery } from "@apollo/client/react";
import EditNeedPage from "../../src/features/needs/CreateNeedPage";
import { NEED_EDIT_DETAIL_QUERY, UPDATE_NEED_MUTATION } from "../../src/features/needs/needs.queries";

const mockPush = jest.fn();
const mockCreate = jest.fn();
const mockUpdate = jest.fn();
let mockNeedId: string | undefined;
const savedImage = "file:///simulator/Library/Caches/ImagePicker/saved.jpg";

jest.mock("next/router", () => ({ useRouter: () => ({ isReady: true, query: mockNeedId ? { needId: mockNeedId } : {}, push: mockPush }) }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }) }));
jest.mock("@apollo/client/react", () => ({ useQuery: jest.fn(), useMutation: jest.fn() }));
jest.mock("../../src/features/auth/AuthProvider", () => ({ useAuth: () => ({ session: { account: { id: "owner" } } }) }));
jest.mock("../../src/features/auth/requireAuth", () => ({ useRequireAuth: () => ({ isAuthenticated: true }) }));
jest.mock("../../src/components/ImageUploadField", () => ({ ImageUploadField: ({ onImageAdded }: { onImageAdded: (url: string) => void }) => (
  <button type="button" onClick={() => onImageAdded("file:///new-invalid-image.jpg")}>Add invalid image</button>
) }));
jest.mock("../../src/components/richText/RichTextEditor", () => ({ RichTextEditor: () => null }));
jest.mock("../../src/components/LocationPicker", () => ({ LocationPicker: () => null }));
jest.mock("../../src/components/DateTimePickerField", () => ({ DateTimePickerField: () => null }));
jest.mock("../../src/features/campaigns/CampaignPicker", () => ({ CampaignPicker: () => null }));

let root: Root;
let container: HTMLDivElement;
beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); });
beforeEach(() => {
  mockNeedId = "need";
  mockPush.mockReset().mockResolvedValue(true);
  mockCreate.mockReset().mockResolvedValue({ data: { createNeed: { need: { id: "created" } } } });
  mockUpdate.mockReset().mockResolvedValue({ data: { updateNeedById: { need: { id: "need" } } } });
  jest.mocked(useMutation).mockImplementation(document => [
    document === UPDATE_NEED_MUTATION ? mockUpdate : mockCreate, { loading: false }
  ] as unknown as ReturnType<typeof useMutation>);
  jest.mocked(useQuery).mockImplementation(document => ({
    loading: false,
    data: document === NEED_EDIT_DETAIL_QUERY ? { needById: {
      id: "need", title: "Saved need", description: "Details", imageUrls: [savedImage],
      location: null, latitude: null, longitude: null, intensity: "SHARING", proposedTopesAmount: 400,
      objectRequired: true, competenceRequired: false, toolingRequired: false, multiplePeopleRequired: false,
      requiredCompetenceText: null, requiredToolingText: null, requiredPeopleCount: null,
      expiresAt: null, campaignNeedsByNeedId: { nodes: [] }
    } } : { allCampaigns: { nodes: [] } }
  }) as unknown as ReturnType<typeof useQuery>);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

async function renderEditor() { await act(async () => { root.render(<EditNeedPage />); }); }
async function submit() {
  await act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}
async function changeTitle(value: string) {
  await act(async () => {
    const input = container.querySelector<HTMLInputElement>('input[name="title"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("saves an edited need with a persisted local image through real Formik validation", async () => {
  await renderEditor();
  await changeTitle("Updated need");
  await submit();
  expect(mockUpdate).toHaveBeenCalledWith({ variables: expect.objectContaining({ id: "need", title: "Updated need", imageUrls: [savedImage] }) });
  expect(mockCreate).not.toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledWith("/needs/manage");
});

it.each(["create", "edit"])("shows otherwise hidden image validation errors on %s and does not send a mutation", async mode => {
  if (mode === "create") mockNeedId = undefined;
  await renderEditor();
  await changeTitle("Need title");
  await act(async () => { [...container.querySelectorAll("button")].find(button => button.textContent === "Add invalid image")!.click(); });
  await submit();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("form.validationError");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Image must have a valid URL");
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(mockCreate).not.toHaveBeenCalled();
  expect(mockPush).not.toHaveBeenCalled();
});

it("continues to surface backend save errors without navigating away", async () => {
  mockUpdate.mockRejectedValue(new Error("Save failed"));
  await renderEditor();
  await submit();
  expect(mockUpdate).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
});