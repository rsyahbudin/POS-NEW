/**
 * `navigator.clipboard` only exists on HTTPS (and localhost), so plain HTTP falls back to the old copy
 * command. If even that is refused, the text is shown in a prompt to copy by hand.
 */
export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);

        return true;
    } catch {
        // a menu that is closing still holds the focus, which would stop the selection below
        await new Promise((resolve) => window.setTimeout(resolve, 100));
        const box = document.createElement('textarea');
        box.value = text;
        box.style.position = 'fixed';
        box.style.opacity = '0';
        (document.querySelector('[role=dialog]') ?? document.body).appendChild(
            box,
        );
        box.focus();
        box.select();
        const done = document.execCommand('copy');
        box.remove();

        if (!done) {
            window.prompt('Salin:', text);
        }

        return done;
    }
}
