/**
 * Browser test of handwritten (maths) photo answers with a fake camera. Needs Playwright, a running server and DATABASE_URL.
 * It seeds its own student/exams and temporarily turns email login off (restored at the end).
 */
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const { execSync } = require("child_process");
const B = process.env.E2E_BASE || "http://localhost:3100"; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const ok = (n, c, x = "") => { results.push(!!c); console.log(c ? "PASS" : "FAIL", n, x); };
const sql = (q) => execSync(`psql "${process.env.DATABASE_URL}" -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
sql(`update "Setting" set value='false' where key='emailEnabled'`); process.on('exit', () => { try { sql(`update "Setting" set value='true' where key='emailEnabled'`); } catch {} });
const run = Date.now().toString(36); const sid = "M" + run;
const qs = `[{"id":"m1","type":"math","text":"Solve 2x+3=7","marks":5,"answerKey":"x=2","rubric":"r"},{"id":"q2","type":"mcq","text":"Pick","options":["A","B"],"marks":1,"answerKey":"A","rubric":"r"}]`;
sql(`insert into "Student"(id,"studentId",name) values ('st${run}','${sid}','Math Student')`);
for (const [k, cam, gal] of [["A", false, false], ["B", true, true]]) {
  sql(`insert into "Exam"(id,title,pattern,criteria,"sourceText",status,"accessToken","requireCamera","allowGallery") values ('ex${k}${run}','MathExam${k} ${run}','p','c','s','published','tok${k}${run}',${cam},${gal})`);
  sql(`insert into "ExamStudent"("examId","studentId") values ('ex${k}${run}','st${run}')`);
  sql(`insert into "Attempt"(id,"examId","studentId","questionsJson","answersJson",status) values ('at${k}${run}','ex${k}${run}','st${run}','${qs}','{}','generated')`);
}
const noBot = () => Object.defineProperty(navigator, "webdriver", { get: () => false });
const strikes = async (p) => Number((await p.locator(".timer").innerText()).match(/Violations (\d+)/)[1]);
const start = async (b, k) => {
  const ctx = await b.newContext({ viewport: { width: 1100, height: 800 }, permissions: ["camera"] }); await ctx.addInitScript(noBot);
  const p = await ctx.newPage(); await p.goto(B); await p.fill("#sid", sid); await p.click("text=Continue"); await p.waitForSelector("text=Math Student");
  await p.click(`.card:has(h2:has-text('MathExam${k}')) button`); await p.waitForURL(/\/take\//); await p.waitForSelector("text=Before you begin"); return p;
};
(async () => {
  const flags = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"];
  let b = await chromium.launch({ args: flags });
  let p = await start(b, "A");
  ok("rules mention handwritten questions", /Handwritten questions/.test(await p.locator("body").innerText()));
  await p.click("text=I understand"); await p.waitForSelector(".timer");
  ok("photo box shown, no gallery button when gallery is off", (await p.locator("text=Your handwritten solution").count()) === 1 && (await p.locator("text=Choose from gallery").count()) === 0);
  const s0 = await strikes(p);
  await p.click("button:has-text('Take photo')"); await p.waitForSelector("text=Capture"); await wait(1200);
  await p.click("button:has-text('Capture')"); await p.waitForSelector("img[alt='page 1']", { timeout: 8000 });
  ok("single photo saved and overlay closed", (await p.locator("button:has-text('Capture')").count()) === 0 && sql(`select count(*) from "AnswerImage" where "attemptId"='atA${run}'`) === "1");
  ok("imageCount incremented", sql(`select "imageCount" from "Attempt" where id='atA${run}'`) === "1");
  // retake in single mode replaces
  await p.click("button:has-text('Retake photo')"); await p.waitForSelector("text=Capture"); await wait(1000); await p.click("button:has-text('Capture')"); await wait(1500);
  ok("single mode: retake replaces the old photo", sql(`select count(*) from "AnswerImage" where "attemptId"='atA${run}'`) === "1" && sql(`select "imageCount" from "Attempt" where id='atA${run}'`) === "1");
  // batch
  await p.click("button:has-text('Several pages')"); await p.click("button:has-text('Add page')"); await p.waitForSelector("text=Capture"); await wait(1000);
  await p.click("button:has-text('Capture')"); await wait(1500); await p.click("button:has-text('Capture')"); await wait(1500);
  ok("overlay stays open in batch mode", (await p.locator("button:has-text('Capture')").count()) === 1);
  await p.click("button:has-text('Done')"); await wait(500);
  ok("batch: 3 photos saved", sql(`select count(*) from "AnswerImage" where "attemptId"='atA${run}'`) === "3" && (await p.locator("img[alt^='page']").count()) === 3);
  ok("taking photos raised no violation", (await strikes(p)) === s0, `${s0} -> ${await strikes(p)}`);
  // gallery refused by server
  const gal = await p.evaluate(async (id) => { const r = await fetch(`/api/attempt/${id}/image?q=m1`, { method: "POST", headers: { "Content-Type": "image/jpeg", "x-source": "gallery" }, body: new Blob([new Uint8Array([0xff,0xd8,0xff,...new Array(3000).fill(1)])]) }); return r.status; }, "atA" + run);
  ok("gallery upload refused when exam disallows it", gal >= 400, String(gal));
  const wrongQ = await p.evaluate(async (id) => (await fetch(`/api/attempt/${id}/image?q=q2`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: new Blob([new Uint8Array([0xff,0xd8,0xff,...new Array(3000).fill(1)])]) })).status, "atA" + run);
  ok("photos only accepted for maths questions", wrongQ >= 400, String(wrongQ));
  const notJpeg = await p.evaluate(async (id) => (await fetch(`/api/attempt/${id}/image?q=m1`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: new Blob([new Uint8Array(3000).fill(65)]) })).status, "atA" + run);
  ok("non-JPEG refused", notJpeg >= 400, String(notJpeg));
  // delete one
  await p.click("button[aria-label='delete photo 3']"); await wait(800);
  ok("student can delete a photo", sql(`select count(*) from "AnswerImage" where "attemptId"='atA${run}'`) === "2" && sql(`select "imageCount" from "Attempt" where id='atA${run}'`) === "2");
  // reload restores
  await p.reload(); await p.waitForSelector("text=Before you begin"); await p.click("text=I understand"); await p.waitForSelector(".timer");
  ok("after reload the saved photos are shown again", (await p.locator("img[alt^='page']").count()) === 2);
  // admin report-data / attempt endpoints need admin; check unauthenticated access is blocked
  const iid = sql(`select id from "AnswerImage" where "attemptId"='atA${run}' limit 1`);
  const code = execSync(`curl -s -o /dev/null -w "%{http_code}" ${B}/api/admin/images/${iid}`).toString();
  ok("answer photo NOT visible without admin login", code === "401", code);
  const code2 = execSync(`curl -s -o /dev/null -w "%{http_code}" ${B}/api/attempt/atA${run}/image/${iid}`).toString();
  ok("answer photo NOT visible without the student's session", code2 === "401", code2);
  await b.close();

  // B: webcam required + gallery allowed
  b = await chromium.launch({ args: flags }); p = await start(b, "B");
  await p.click("text=I understand"); await p.waitForSelector(".timer"); await p.locator("video").first().waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
  ok("gallery button shown when allowed", (await p.locator("text=Choose from gallery").count()) === 1);
  const t0 = await strikes(p);
  await p.click("button:has-text('Take photo')"); await p.waitForSelector("text=Capture"); await wait(5000); // longer than the 3 s camera watch
  await p.click("button:has-text('Capture')"); await p.waitForSelector("img[alt='page 1']", { timeout: 8000 }); await wait(5000);
  ok("webcam exam: photo taken without 'camera off' strike or overlay", (await strikes(p)) === t0 && (await p.locator("text=Camera is off").count()) === 0, `${t0} -> ${await strikes(p)}`);
  ok("proctor camera preview resumed after the photo", await p.locator("video").first().isVisible() && await p.evaluate(() => { const v = document.querySelector("video"); return !!v && !!v.srcObject && v.srcObject.getVideoTracks()[0]?.readyState === "live"; }));
  await b.close();

  // C: permission denied, gallery off -> cannot start
  b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1100, height: 800 } }); await ctx.addInitScript(noBot);
  p = await ctx.newPage(); await p.goto(B); await p.fill("#sid", sid); await p.click("text=Continue"); await p.waitForSelector("text=Math Student");
  await p.click(".card:has(h2:has-text('MathExamA')) button"); await p.waitForURL(/\/take\//); await p.waitForSelector("text=Before you begin"); await p.click("text=I understand"); await wait(1500);
  ok("maths exam without camera access (gallery off) cannot start", (await p.locator(".err").count()) > 0, await p.locator("body").innerText().then((t) => t.slice(0, 80)));
  await b.close();
  console.log(results.every(Boolean) ? "ALL PASSED" : "SOME FAILED"); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log("FAIL", e.message.split("\n").slice(0, 4).join(" | ")); process.exit(1); });
