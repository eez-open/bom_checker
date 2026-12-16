import { create } from "zustand";
import { setBaseCurrency } from "../../shared/currency";
import { numberLocale, numbersFor, type Numbers } from "../../shared/numbers";
import { defaultSettings, type AppSettings } from "../../shared/settings";

/** Non-secret app settings, as last loaded or saved, and the system's
 *  locale for numbers. */
export const useAppSettings = create<{
    settings: AppSettings;
    systemLocale: string;
}>()(() => ({
    settings: defaultSettings(),
    systemLocale: navigator.language
}));

export function setAppSettings(settings: AppSettings): void {
    // Before the components that calculate prices render again (#93).
    setBaseCurrency(settings.general.currency);
    useAppSettings.setState({ settings });
}

/** The currency prices are compared and added up in (#93); components
 *  that calculate or show prices re-render when it changes. */
export function useBaseCurrency(): string {
    return useAppSettings(state => state.settings.general.currency);
}

export function loadAppSettings(): void {
    window.api.settings
        .get()
        .then(setAppSettings)
        .catch((error: unknown) =>
            console.error("Failed to load settings", error)
        );
    window.api.app
        .getInfo()
        .then(info =>
            useAppSettings.setState({ systemLocale: info.systemLocale })
        )
        .catch((error: unknown) =>
            console.error("Failed to get the system locale", error)
        );
}

function numbersOf(state: {
    settings: AppSettings;
    systemLocale: string;
}): Numbers {
    return numbersFor(
        numberLocale(
            state.settings.general.decimalSeparator,
            state.systemLocale
        )
    );
}

/** How numbers look, as chosen in Settings → General (#37). */
export function useNumbers(): Numbers {
    return useAppSettings(numbersOf);
}

/** The same outside components, e.g. for exports. */
export function currentNumbers(): Numbers {
    return numbersOf(useAppSettings.getState());
}
