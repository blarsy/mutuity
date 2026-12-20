/** @jest-environment jsdom */
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { CategoriesPicker } from "../../src/components/CategoriesPicker";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

it("styles the add-category trigger like the campaign picker button", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <CategoriesPicker
          options={[]}
          selected={[]}
          localizedLabel={option => option.label}
          onChange={() => {}}
        />
      );
    });
    const trigger = container.querySelector('button[aria-haspopup="dialog"]') as HTMLButtonElement;
    expect(trigger.textContent).toBe("categories.addButton");
    expect(trigger.className).toContain("MuiButton-outlinedPrimary");
    expect(trigger.className).toContain("MuiButton-sizeMedium");
  } finally {
    act(() => root.unmount());
    container.remove();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  }
});

it("uses a full-width search button and keeps selected categories removable", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  function Picker() {
    const [selected, setSelected] = useState<number[]>([]);
    return <CategoriesPicker searchTrigger options={[{ code: 1, label: "Food", labelFr: "Alimentation" }]}
      selected={selected} localizedLabel={option => option.label} onChange={setSelected} />;
  }
  try {
    await act(async () => { root.render(<Picker />); });
    const trigger = container.querySelector('button[aria-haspopup="dialog"]') as HTMLButtonElement;
    expect(trigger.textContent).toBe("categories.allCategories");
    expect(trigger.className).toContain("MuiButton-fullWidth");
    expect(trigger.className).toContain("MuiButton-outlinedPrimary");
    await act(async () => { trigger.click(); });
    const checkbox = document.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => { checkbox.click(); });
    const confirm = Array.from(document.querySelectorAll("button")).find(button => button.textContent === "categories.confirm")!;
    await act(async () => { confirm.click(); });
    expect(trigger.textContent).toBe("Food");
    const chip = container.querySelector(".MuiChip-root")!;
    expect(chip.textContent).toBe("Food");
    await act(async () => { chip.querySelector('[data-testid="CancelIcon"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(container.querySelector(".MuiChip-root")).toBeNull();
    expect(trigger.textContent).toBe("categories.allCategories");
    await act(async () => { trigger.click(); });
    expect((document.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false);
  } finally {
    act(() => root.unmount()); container.remove();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  }
});