import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
const require=createRequire(import.meta.url);
const playwright=require(path.join(process.env.PR_PLAYWRIGHT_MODULES,"playwright"));
const output=process.env.PR_ARTIFACT_DIR;
const destination=process.env.PR_SCREENSHOT_DIR || output;
fs.mkdirSync(destination,{recursive:true});
const browser=await playwright.chromium.launch({headless:true, ...(process.env.PR_BROWSER_CHANNEL ? {channel:process.env.PR_BROWSER_CHANNEL} : {})});
try{
  const page=await browser.newPage();
  for (const name of ["prime-radiant-fixture", "prime-radiant-simulation-settings", "prime-radiant-simulation-review"]) {
    if (!fs.existsSync(path.join(output, name + ".html"))) continue;
    await page.setViewportSize({width:1440,height:1100});
    await page.goto(pathToFileURL(path.join(output,name + ".html")).href);
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)) throw new Error(name + ": desktop layout overflows");
    const prefix = name === "prime-radiant-fixture" ? "prime-radiant" : name;
    await page.screenshot({path:path.join(destination,prefix + "-desktop.png"),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)) throw new Error(name + ": mobile layout overflows");
    await page.screenshot({path:path.join(destination,prefix + "-mobile.png"),fullPage:true});
  }
  console.log("Desktop/mobile screenshots captured; mobile has no horizontal overflow.");
}finally{await browser.close();}
