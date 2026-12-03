/* ============================================================
   启动序列编排 —— 两段式（按需求定制）：
   ① displayBootLog()     boot 日志逐行打印（节奏算法照搬）
   ② displayTitleScreen() glitch 标题屏 = 最终画面：
      标题常驻 + 每 4s 重放一次短促 glitch 抖动
   （原版的第三段"UI 三栏展开"按需求取消）
   ============================================================ */

import { escapeHtml, delay } from "./util.js";

const BOOT_LOG_URL = "assets/misc/boot_log.txt";   // 原版 boot_log.txt（GPL-3.0）

export async function runBootSequence(audio, hooks = {}) {
    await displayBootLog(audio);
    await displayTitleScreen(audio, hooks);
}

/* ---------- ① boot 日志逐行打印 ---------- */
async function displayBootLog(audio) {
    const bootScreen = document.getElementById("boot_screen");
    const text = await (await fetch(BOOT_LOG_URL)).text();
    const log = text.split("\n");

    // 节奏控制照搬原版 displayLine() 的 switch(true)：
    // 开头几行慢 → 中段 25-30ms 快速滚动 → 关键节点卡顿 → 末尾减速
    const wait = idx => {
        if (idx <= 4) return 500;
        if (idx > 4 && idx < 25) return 30;
        if (idx === 25) return 400;
        if (idx === 42) return 300;
        if (idx > 42 && idx < 82) return 25;
        if (idx >= log.length - 2 && idx < log.length) return 300;
        return Math.pow(1 - (idx / 1000), 3) * 25;   // 默认：随进度略加快
    };

    let i = 0;
    while (typeof log[i] !== "undefined") {
        if (log[i] === "Boot Complete") {
            audio.granted.play();    // 最后一行换成"授权通过"音效
        } else {
            audio.stdout.play();     // 每行一个终端输出音
        }
        bootScreen.innerHTML += escapeHtml(log[i]) + "<br/>";

        // 原版在打印第 2 行后追加一行内核版本（case 2 fallthrough 的效果）
        if (i === 2) {
            bootScreen.innerHTML += escapeHtml(
                `eDEX-UI Kernel version 2.2.8 boot at ${new Date().toString()}; root:xnu-1699.22.73~1/RELEASE_X86_64`
            ) + "<br/>";
        }

        i++;
        await delay(wait(i));
    }
    await delay(300);   // 打印完停 300ms 再进标题屏（同原版）
}

/* ---------- ② glitch 标题屏 ---------- */

// 标题词：数字生命主题。换词只改这一行——glitch 撕裂的伪元素文字
// 通过 CSS 变量 --boot-title 同步跟随（boot.css 里 content 引用它）
const TITLE = "SENTIENCE";
const SUBTITLE = "DIGITAL LIFE FORM // AWAKENED";

async function displayTitleScreen(audio, hooks = {}) {
    const bootScreen = document.getElementById("boot_screen");
    bootScreen.innerHTML = "";
    audio.theme.play();

    // CSS 变量值需自带引号（content 接收 <string> token）
    document.documentElement.style.setProperty("--boot-title", JSON.stringify(TITLE));

    // 以下节奏与 body class 切换精确复刻原版 displayTitleScreen()
    await delay(400);
    document.body.setAttribute("class", "");            // 网格背景露出
    bootScreen.setAttribute("class", "center");
    bootScreen.innerHTML =
        "<h1>" + TITLE + "</h1>" +
        '<p class="title_sub">' + SUBTITLE + "</p>";

    await delay(200);
    document.body.setAttribute("class", "solidBackground");

    await delay(100);
    const title = bootScreen.querySelector("h1");
    title.setAttribute("style",
        "background-color: var(--accent); border-bottom: 0.46vh solid var(--accent);");

    await delay(300);
    title.setAttribute("style", "border: 0.46vh solid var(--accent);");

    await delay(100);
    title.setAttribute("style", "");
    title.setAttribute("class", "glitch");              // 进入删格化撕裂

    await delay(500);
    document.body.setAttribute("class", "");
    title.setAttribute("class", "");
    title.setAttribute("style", "border: 0.46vh solid var(--accent);");

    // 标题常驻在网格背景上，每 4s 重放一次 500ms 的删格化抖动；
    // 停留期结束后停止抖动并回调——流程交给过场阶段（CRT 短路起）
    const glitchLoop = setInterval(() => {
        title.setAttribute("class", "glitch");
        setTimeout(() => title.setAttribute("class", ""), 500);
    }, 4000);
    await delay(hooks.titleHoldMs ?? 9000);
    clearInterval(glitchLoop);
    hooks.onTitleDone?.();
}
