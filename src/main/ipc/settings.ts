import { z } from "zod";
import { ALTERNATIVES_POLICIES } from "../../shared/alternatives";
import { CURRENCIES } from "../../shared/currency";
import { exportPresetSchema } from "../../shared/export";
import { IpcChannel } from "../../shared/ipc";
import { SUPPLIER_IDS } from "../../shared/model";
import { ACCOUNT_IDS, SUPPLIER_SETTINGS } from "../../shared/supplier-config";
import { DECIMAL_SEPARATORS } from "../../shared/numbers";
import { normalizeOrder } from "../../shared/settings";
import { validateSupplierConfig } from "../../shared/supplier-config";
import { forgetConnections, getLastConnections } from "../collection/session";
import { confirm } from "../dialogs";
import { updateSettings, getSettings } from "../settings/settings-store";
import {
    changePassword,
    checkPassword,
    closeSettings,
    createVaultWithPassword,
    getSecret,
    getSecretStatus,
    getSupplierSecrets,
    getVaultState,
    lock,
    openSettings,
    resetVault,
    saveSecrets,
    unlock
} from "../vault/vault";
import { handle, on } from "./handle";

const supplierId = z.enum(SUPPLIER_IDS);
const accountId = z.enum(ACCOUNT_IDS);
const token = z.string().min(1);
const password = z.string();
const generalSchema = z.object({
    supplierOrder: z.array(supplierId),
    logApiResponses: z.boolean(),
    exportPresets: z.array(exportPresetSchema).max(50),
    decimalSeparator: z.enum(DECIMAL_SEPARATORS),
    currency: z.enum(CURRENCIES.map(([code]) => code)),
    alternatives: z.enum(ALTERNATIVES_POLICIES)
});
const configSchema = z.record(z.string(), z.union([z.string(), z.number()]));
const secretChangesSchema = z.record(z.string(), z.string().nullable());

export function registerSettingsHandlers(): void {
    handle(IpcChannel.SettingsGet, () => getSettings());
    handle(IpcChannel.SettingsGetLastConnections, () => getLastConnections());

    handle(IpcChannel.SettingsSaveGeneral, (_context, general) => {
        const parsed = generalSchema.parse(general);
        return updateSettings(settings => ({
            ...settings,
            general: {
                ...parsed,
                supplierOrder: normalizeOrder(parsed.supplierOrder)
            }
        }));
    });

    handle(
        IpcChannel.SettingsSaveSupplier,
        async (_context, sessionToken, supplier, config, secrets) => {
            const id = accountId.parse(supplier);
            const values = configSchema.parse(config);
            const errors = validateSupplierConfig(id, values);
            if (Object.keys(errors).length > 0) {
                throw new Error(
                    `Invalid settings: ${Object.keys(errors).join(", ")}`
                );
            }
            // Secrets first: this also checks the settings session.
            await saveSecrets(
                token.parse(sessionToken),
                id,
                secretChangesSchema.parse(secrets)
            );
            // Without credentials, it no longer matters when the supplier
            // was last used (#82).
            const left = getSupplierSecrets(id) ?? {};
            if (
                SUPPLIER_SETTINGS[id].fields.every(
                    field => field.kind !== "secret" || !left[field.key]
                )
            ) {
                await forgetConnections([id]);
            }
            return updateSettings(settings => ({
                ...settings,
                suppliers: { ...settings.suppliers, [id]: values }
            }));
        }
    );

    handle(IpcChannel.VaultGetState, () => getVaultState());
    handle(IpcChannel.VaultCreate, (_context, newPassword) =>
        createVaultWithPassword(password.parse(newPassword))
    );
    handle(IpcChannel.VaultOpenSettings, (_context, enteredPassword) =>
        openSettings(password.parse(enteredPassword))
    );
    on(IpcChannel.VaultCloseSettings, (_context, sessionToken) =>
        closeSettings(token.parse(sessionToken))
    );
    handle(IpcChannel.VaultGetSecretStatus, (_context, sessionToken) =>
        getSecretStatus(token.parse(sessionToken))
    );
    handle(IpcChannel.VaultGetSecret, (_context, sessionToken, supplier, key) =>
        getSecret(
            token.parse(sessionToken),
            accountId.parse(supplier),
            z.string().parse(key)
        )
    );
    handle(
        IpcChannel.VaultChangePassword,
        (_context, currentPassword, newPassword) =>
            changePassword(
                password.parse(currentPassword),
                password.parse(newPassword)
            )
    );
    // Main asks for confirmation itself, so this can't happen unnoticed.
    handle(IpcChannel.VaultReset, async ({ window }) => {
        const confirmed = await confirm(window, {
            message: "Delete the password and all stored API credentials?",
            detail:
                "You'll set a new password and enter the API credentials " +
                "of every supplier again. This can't be undone.",
            confirmLabel: "Delete"
        });
        if (confirmed) {
            await resetVault();
            await forgetConnections(ACCOUNT_IDS);
        }
        return confirmed;
    });
    handle(IpcChannel.VaultLock, () => lock());
    handle(IpcChannel.VaultUnlock, (_context, enteredPassword) =>
        unlock(password.parse(enteredPassword))
    );
    handle(IpcChannel.VaultCheckPassword, (_context, enteredPassword) =>
        checkPassword(password.parse(enteredPassword))
    );
}
