import { app, BrowserWindow, dialog, shell } from "electron";
import { log } from "./logging";
import { checkForUpdate } from "./updates";

async function messageBox(
    options: Electron.MessageBoxOptions
): Promise<number> {
    const window = BrowserWindow.getFocusedWindow();
    const { response } = window
        ? await dialog.showMessageBox(window, options)
        : await dialog.showMessageBox(options);
    return response;
}

export async function showAbout(): Promise<void> {
    const logFile = log.transports.file.getFile().path;
    const response = await messageBox({
        type: "info",
        title: `About ${app.getName()}`,
        message: `${app.getName()} ${app.getVersion()}`,
        detail: [
            `Electron ${process.versions.electron}`,
            `Chromium ${process.versions.chrome}`,
            `Node.js ${process.versions.node}`,
            "",
            `Log file: ${logFile}`
        ].join("\n"),
        buttons: ["OK", "Show Log File", "Check for Updates…"],
        defaultId: 0,
        cancelId: 0,
        noLink: true
    });
    if (response === 1) {
        shell.showItemInFolder(logFile);
    } else if (response === 2) {
        await showUpdateCheck();
    }
}

/** Help → Check for Updates… and the About box's button (#92): whether a
 *  newer version has been released on GitHub, with a link to it. */
export async function showUpdateCheck(): Promise<void> {
    const current = app.getVersion();
    const result = await checkForUpdate(current);
    const title = "Check for Updates";
    switch (result.kind) {
        case "newer": {
            log.info(`Version ${result.version} is available.`);
            const response = await messageBox({
                type: "info",
                title,
                message: `${app.getName()} ${result.version} is available.`,
                detail: `You have ${current}. The release page on GitHub has the installers and what's new.`,
                buttons: ["Open Release Page", "Close"],
                defaultId: 0,
                cancelId: 1,
                noLink: true
            });
            if (response === 0) {
                await shell.openExternal(result.url);
            }
            return;
        }
        case "latest":
            await messageBox({
                type: "info",
                title,
                message: `${app.getName()} ${current} is the latest version.`,
                buttons: ["OK"],
                noLink: true
            });
            return;
        case "error":
            log.warn("Update check failed:", result.message);
            await messageBox({
                type: "warning",
                title,
                message: "Can't check for updates.",
                detail: result.message,
                buttons: ["OK"],
                noLink: true
            });
            return;
    }
}
