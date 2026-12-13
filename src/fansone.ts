import axios, { AxiosInstance } from "axios";
import { type Config } from "./config.js";
import { createBrowser } from "./browser.js";
import { BasePageResponse, BaseResponse, Post, Subscription } from "./fansone.d.js";

export class FansoneApi {

    private axios: AxiosInstance;
    public cookiesString?: string;
    private onCookiesUpdated?: (cookies: string) => Promise<void> | void;
    private reloginPromise?: Promise<void>;
    private userInfo: {
        username?: string;
        userId?: string;
        uid?: string;
    } = {};

    constructor(
        config: Config['fansone'] | undefined,
        options?: {
            onCookiesUpdated?: (cookies: string) => Promise<void> | void;
        },
    ) {
        this.onCookiesUpdated = options?.onCookiesUpdated;
        this.axios = axios.create({
            baseURL: 'https://fansone.co/api'
        })
        if (config?.cookies) {
            this.cookiesString = config.cookies;
            this.parseCookiesUserInfo();
            this.axios.defaults.headers.common['Cookie'] = this.cookiesString;
        }
    }

    public async init(relogin: boolean = false) {
        if (!this.cookiesString || relogin) {
            console.log('Please enter your credentials and log in via the browser window. The browser window will close automatically after logging in.');
            const cookiesString = await this.loginByBrowser();
            this.cookiesString = cookiesString;
            this.parseCookiesUserInfo();
            this.axios.defaults.headers.common['Cookie'] = cookiesString;
            await this.onCookiesUpdated?.(cookiesString);
        }
    }

    private async relogin() {
        if (!this.reloginPromise) {
            this.reloginPromise = (async () => {
                console.warn('Cookies expired or invalid (401), opening browser to log in again...');
                await this.init(true);
            })().finally(() => {
                this.reloginPromise = undefined;
            });
        }
        await this.reloginPromise;
    }

    public getUserInfo() {
        return { ...this.userInfo };
    }

    private parseCookiesUserInfo() {
        this.userInfo = {};
        if (!this.cookiesString) {
            return;
        }
        this.cookiesString.split('; ').forEach(cookie => {
            const [name, value] = cookie.split('=');
            if (name === 'uid') {
                this.userInfo.uid = value;
            }
            if (name === 'userId') {
                this.userInfo.userId = value;
            }
            if (name === 'username') {
                this.userInfo.username = value;
            }
        });
    }

    private async loginByBrowser() {
        const browser = await createBrowser();
        try {
            const page = await browser.newPage();
            await page.goto('https://fansone.co/login');
            await page.waitForURL(/^https:\/\/fansone\.co(\/[a-zA-Z-]+)?\/explore(\/|$)/, {
                timeout: 120_000,
            });
            const cookies = await page.context().cookies();
            return cookies.map(cookie => cookie.name + '=' + cookie.value).join('; ');
        } finally {
            await browser.close();
        }
    }

    private async withRetry<T>(fn: () => Promise<T>, label: string, maxRetries = 3): Promise<T> {
        let hasReloggedIn = false;
        let attempt = 1;
        while (attempt <= maxRetries) {
            try {
                return await fn();
            } catch (error) {
                if (axios.isAxiosError(error) && error.response?.status === 401) {
                    if (hasReloggedIn) {
                        throw error;
                    }
                    hasReloggedIn = true;
                    await this.relogin();
                    continue;
                }
                if (attempt >= maxRetries) {
                    throw error;
                }
                const wait = 500 * (2 ** (attempt - 1));
                console.warn(`${label} failed, retrying after ${wait}ms (${attempt}/${maxRetries})`);
                await new Promise(resolve => setTimeout(resolve, wait));
                attempt += 1;
            }
        }
        throw new Error(`${label} failed`);
    }

    public async getSubscriptions({
        page = 1,
        limit = 100,
        type = 'subscribing'
    }: {
        page?: number;
        limit?: number;
        type?: 'subscribing' | 'expired' | 'all';
    }) {
        const response = await this.withRetry(
            () => this.axios.get<BasePageResponse<Subscription>>('/subscription', {
                params: {
                    uid: this.userInfo.uid,
                    page,
                    limit,
                    type,
                },
            }),
            'Failed to get subscriptions',
        );
        if (response.status !== 200 || !response.data.success) {
            throw new Error('Failed to get subscriptions');
        }
        return response.data;
    }

    public async getPosts({
        page = 1,
        limit = 100,
        type = 'all',
        username,
    }: {
        page?: number;
        limit?: number;
        type?: 'all' | 'video' | 'picture';
        username: string;
    }) {
        const response = await this.withRetry(
            () => this.axios.get<BasePageResponse<Post>>('/post', {
                params: {
                    page,
                    limit,
                    type,
                    username,
                    uid: this.userInfo.uid,
                    isEnablePager: false,
                },
            }),
            'Failed to get posts',
        );
        if (response.status !== 200 || !response.data.success) {
            throw new Error('Failed to get posts');
        }
        return response.data;
    }

    public async getVideoSignedUrl({
        videoId,
        domain,
    }: {
        videoId: string;
        domain: string;
    }) {
        const response = await this.withRetry(
            () => this.axios.get<BaseResponse<{
                url: string;
            }>>('/bunny/signed-url', {
                params: {
                    videoId,
                    domain,
                },
            }),
            'Failed to get video signed URL',
        );
        if (response.status !== 200 || !response.data.success) {
            throw new Error('Failed to get video signed URL');
        }
        return response.data.url;
    }
}