import { initConfig, readConfig } from "./config.js";
import { initData } from "./data.js";
import { dirExistsOrMkdir } from "./utils.js";
import { getDownloadsDir, getTempDir, setConfig } from "./consts.js";

export const bootstrap = async () => {
    await initConfig();
    const config = await readConfig();
    setConfig(config);
    try {
        await dirExistsOrMkdir(getTempDir());
    } catch (error) {
        throw new Error(
            `Cannot create download directory "${getDownloadsDir()}". `
            + 'Check that the drive exists and is connected, or change download.location in config.yaml.',
            { cause: error },
        );
    }
    await initData();
}