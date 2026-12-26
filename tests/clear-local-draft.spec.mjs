import { expect, test } from "@playwright/test";

const tool = "/tools/llms-txt-generator/";
const draftKey = "jbt.llms.form";
const hintKey = "jbt.llms.hinted";
const paidKey = "jbt.pro.llms-deluxe";
const fakePaidMarker = JSON.stringify({ref:"synthetic-fixture",at:"2026-12-25T00:00:00Z"});
const ids = ["site-name", "site-url", "summary", "about", "pages-key", "pages-products", "pages-guides", "notes", "contact-email"];
const clear = page => page.locator("#btn-clear-draft");
async function loadExample(page) {
  await page.goto(tool);
  await page.locator("#btn-try").click();
  await expect(page.locator("#output-text")).toBeVisible();
}
async function emptyFields(page) {
  for (const id of ids) await expect(page.locator("#" + id)).toHaveValue("");
  await expect(page.locator("#output-text")).toHaveText("");
  await expect(page.locator("#line-numbers")).toHaveText("");
  await expect(page.locator("#example-tag")).toHaveClass(/is-hidden/);
  await expect(page.locator("#codebox")).toHaveClass(/is-empty/);
  await expect(page.locator("#action-bar")).toHaveClass(/is-hidden/);
}
test("clear only the tool draft, output and validation; reload stays empty", async ({page}) => {
  await loadExample(page);
  await page.evaluate(({hintKey,paidKey,fakePaidMarker}) => {
    localStorage.setItem(hintKey,"1");
    localStorage.setItem(paidKey,fakePaidMarker);
    sessionStorage.setItem(paidKey,"session-fixture");
    localStorage.setItem("other.tool","preserve");
  },{hintKey,paidKey,fakePaidMarker});
  await clear(page).focus();
  await expect(clear(page)).toBeFocused();
  page.once("dialog", async dialog => {
    expect(dialog.message()).toMatch(/downloaded files/i);
    await dialog.accept();
  });
  await page.keyboard.press("Enter");
  await emptyFields(page);
  await expect(page.locator("#site-name")).toBeFocused();
  await expect(page.locator("#site-name")).not.toHaveClass(/\b(ok|err)\b/);
  await expect(page.locator("#draft-status")).toHaveText(/local draft cleared/i);
  const keys=await page.evaluate(({draftKey,hintKey,paidKey})=>[localStorage.getItem(draftKey),localStorage.getItem(hintKey),localStorage.getItem(paidKey),sessionStorage.getItem(paidKey),localStorage.getItem("other.tool")],{draftKey,hintKey,paidKey});
  expect(keys).toEqual([null,"1",fakePaidMarker,"session-fixture","preserve"]);
  await page.reload();
  await emptyFields(page);
  expect(await page.evaluate(key=>localStorage.getItem(key),draftKey)).toBeNull();
});
test("cancel preserves draft and focus",async({page})=>{
  await loadExample(page);
  const before=await page.evaluate(key=>localStorage.getItem(key),draftKey);
  page.once("dialog",d=>d.dismiss());
  await clear(page).click();
  await expect(clear(page)).toBeFocused();
  expect(await page.evaluate(key=>localStorage.getItem(key),draftKey)).toBe(before);
  await expect(page.locator("#site-name")).toHaveValue("Amaro & Co.");
});
test("denied deletion clears visible draft, never confirms stored deletion",async({page})=>{
  await loadExample(page);
  const before=await page.evaluate(key=>localStorage.getItem(key),draftKey);
  await page.evaluate(()=>{Storage.prototype.removeItem=()=>{throw new Error("blocked");};});
  page.once("dialog",d=>d.accept());
  await clear(page).click();
  await emptyFields(page);
  await expect(page.locator("#draft-status")).toHaveText(/saved.*could not be verified/i);
  expect(await page.evaluate(key=>localStorage.getItem(key),draftKey)).toBe(before);
});
test("silent storage no-op reports uncertainty and preserves other keys",async({page})=>{
  await loadExample(page);
  const before=await page.evaluate(key=>localStorage.getItem(key),draftKey);
  await page.evaluate(()=>{Storage.prototype.removeItem=()=>{};});
  page.once("dialog",d=>d.accept());
  await clear(page).click();
  await emptyFields(page);
  await expect(page.locator("#draft-status")).toHaveText(/saved.*could not be verified/i);
  expect(await page.evaluate(key=>localStorage.getItem(key),draftKey)).toBe(before);
});
test("missing required field wipes stale plaintext while retaining normal draft",async({page})=>{
  await loadExample(page);
  await page.locator("#site-name").fill("");
  await expect(page.locator("#output-text")).toHaveText("");
  await expect(page.locator("#line-numbers")).toHaveText("");
  await page.reload();
  await expect(page.locator("#contact-email")).toHaveValue("hello@amaroandco.com");
  await page.locator("#site-name").fill("Fixture");
  await expect(page.locator("#output-text")).toContainText("# Fixture");
});
test("clear propagates to another tab without recreating the key",async({context})=>{
  const a=await context.newPage(),b=await context.newPage();
  await loadExample(a);await b.goto(tool);
  await expect(b.locator("#site-name")).toHaveValue("Amaro & Co.");
  a.once("dialog",d=>d.accept());await clear(a).click();
  await emptyFields(b);
  await expect(b.locator("#draft-status")).toHaveText(/another tab/i);
  expect(await b.evaluate(key=>localStorage.getItem(key),draftKey)).toBeNull();
});


test("a stale cross-tab removal or unrelated key must not wipe a newer draft",async({page})=>{
  await loadExample(page);
  await page.locator("#site-name").fill("Newer synthetic draft");
  await page.evaluate(({draftKey})=>{
    window.dispatchEvent(new StorageEvent("storage",{key:draftKey,newValue:null,storageArea:localStorage}));
    window.dispatchEvent(new StorageEvent("storage",{key:"unrelated",newValue:null,storageArea:localStorage}));
  },{draftKey});
  await expect(page.locator("#site-name")).toHaveValue("Newer synthetic draft");
  await expect(page.locator("#output-text")).toContainText("# Newer synthetic draft");
});
test("clear draft remains a reachable 44px action at 320 and 390 CSS pixels",async({page})=>{
  for(const width of [320,390]){
    await page.setViewportSize({width,height:568});
    await loadExample(page);
    const b=await clear(page).boundingBox();
    expect(b).not.toBeNull();
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x+b.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  }
});


async function disableCopy(page) {
  await page.evaluate(()=>{
    Object.defineProperty(navigator,"clipboard",{value:{writeText:()=>Promise.reject(Error("synthetic denied"))},configurable:true});
    document.execCommand=()=>false;
  });
}
test("verified cross-tab clear scrubs owned manual copy dialog only",async({context})=>{
  const a=await context.newPage(), b=await context.newPage();await loadExample(a);await b.goto(tool);
  await disableCopy(b);await b.locator("#btn-copy").evaluate(el=>el.click());
  const owned=b.locator("dialog[open] textarea");await expect(owned).toHaveValue(/Amaro & Co/);
  // Unrelated dialog state is outside this tool's copy generation.
  await b.evaluate(()=>{const d=document.createElement("dialog");d.id="other-fixture-dialog";d.innerHTML='<textarea>separate fixture</textarea>';document.body.append(d);});
  a.once("dialog",d=>d.accept());await clear(a).click();await emptyFields(b);
  await expect(owned).toHaveCount(0);await expect(b.locator("#other-fixture-dialog textarea")).toHaveValue("separate fixture");
  expect(await b.evaluate(()=>[...document.querySelectorAll("textarea")].some(t=>t.value.includes("Amaro & Co")))).toBe(false);
});
test("delayed clipboard rejection cannot reopen canceled generation; newer copy still works",async({page})=>{
  await loadExample(page);await page.evaluate(()=>{Object.defineProperty(navigator,"clipboard",{value:{writeText:()=>new Promise((_,reject)=>{window.fixtureReject=reject})},configurable:true});document.execCommand=()=>false;});
  await page.locator("#btn-copy").evaluate(el=>el.click());await expect.poll(()=>page.evaluate(()=>typeof window.fixtureReject)).toBe("function");
  page.once("dialog",d=>d.accept());await clear(page).click();await page.evaluate(()=>window.fixtureReject(Error("delayed fixture")));
  await emptyFields(page);await expect(page.locator("dialog[open] textarea")).toHaveCount(0);
  await page.locator("#site-name").fill("New fixture");await page.locator("#site-url").fill("https://example.invalid");await page.locator("#summary").fill("New text");
  await disableCopy(page);await page.locator("#btn-copy").evaluate(el=>el.click());await expect(page.locator("dialog[open] textarea")).toHaveValue(/New fixture/);
});
test("initial read failure preserves existing storage and exposes warning without implicit write",async({context})=>{
  const a=await context.newPage();await loadExample(a);const before=await a.evaluate(k=>localStorage.getItem(k),draftKey);
  await context.addInitScript(key=>{let first=true;const g=Storage.prototype.getItem;Storage.prototype.getItem=function(k){if(k===key&&first){first=false;throw Error("synthetic unavailable read");}return g.call(this,k);};},draftKey);
  const b=await context.newPage();await b.goto(tool);await emptyFields(b);await expect(b.locator("#draft-status")).toHaveText(/saved draft could not be read/i);
  expect(await a.evaluate(k=>localStorage.getItem(k),draftKey)).toBe(before);
  await b.reload(); // the injected failure repeats; neither load is permission to overwrite.
  expect(await a.evaluate(k=>localStorage.getItem(k),draftKey)).toBe(before);
});

test("unverified save warns and successful deliberate retry clears stale warning",async({page})=>{
  await loadExample(page);const before=await page.evaluate(k=>localStorage.getItem(k),draftKey);
  await page.evaluate(key=>{const s=Storage.prototype.setItem;window.fixtureRestoreSet=()=>Storage.prototype.setItem=s;Storage.prototype.setItem=function(k,v){if(k!==key)return s.call(this,k,v);};},draftKey);
  await page.locator("#site-name").fill("Fixture unsaved");await expect(page.locator("#draft-status")).toHaveText(/could not be verified as saved/);
  expect(await page.evaluate(k=>localStorage.getItem(k),draftKey)).toBe(before);
  await page.evaluate(()=>window.fixtureRestoreSet());await page.locator("#site-name").fill("Fixture verified retry");
  await expect(page.locator("#draft-status")).toHaveText(/current local draft saved/i);
  expect(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),draftKey)).siteName).toBe("Fixture verified retry");
});
