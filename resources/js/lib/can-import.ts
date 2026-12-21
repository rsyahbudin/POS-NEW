/** Mirrors Importer::allows() so the import button is hidden when the request would 403. */
export function canImport(
    type: string,
    permissions: string[] | undefined,
): boolean {
    const p = permissions ?? [];
    const has = (name: string) => p.includes(name);

    switch (type) {
        case 'count':
            return has('count-stock');
        case 'purchase':
            return (
                (has('manage-inventory') && has('import-data')) ||
                has('record-purchase')
            );
        case 'ingredients':
        case 'recipes':
            return has('manage-inventory') && has('import-data');
        case 'products':
        case 'menu-options':
            return has('manage-menu') && has('import-data');
        case 'assets':
            return has('manage-assets') && has('import-data');
        case 'users':
            return has('manage-users') && has('import-data');
        case 'tables':
            return has('manage-tables') && has('import-data');
        case 'suppliers':
            return has('manage-suppliers') && has('import-data');
        default:
            return false;
    }
}

export function importPermissions(
    user: { permissions?: string[] } | null | undefined,
): string[] {
    return user?.permissions ?? [];
}
