import type { EasyTabsBridge } from '../../shared/ipc';

declare global {
    interface Window {
        readonly easyTabs: EasyTabsBridge;
    }
}
