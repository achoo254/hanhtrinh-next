import type { ShellBrand } from '@achoo254/app-shell';
import { defineBrand } from '@achoo254/brand';
import config from '../../../brand.config.json';

/** The product's brand (name, domain) from brand.config.json: never write the product name in code. */
export const brand = defineBrand(config);

/** What the shared shell shows of the app: name, root domain and mark (the brand icon the build serves). */
export const SHELL_BRAND: ShellBrand = { appName: brand.appName, domain: brand.primaryTenant.domain, markSrc: '/icon.svg' };

/** The ecosystem's home page. */
export const HOME_URL = `https://${brand.primaryTenant.domain}`;

/** Where an account is deleted: only at the account service, which then tells every app to delete its data. */
export const ACCOUNT_DELETE_URL = `${brand.primaryTenant.issuer}/account#account-delete`;
