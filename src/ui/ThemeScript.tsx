/** Sets data-theme on <html> before first paint so a stored choice never flashes. */
const CODE = `try{var t=localStorage.getItem('kw-theme');if(t==='light'||t==='dark'||t==='system')document.documentElement.dataset.kwTheme=t}catch(e){}`;

export function ThemeScript({ nonce }: { nonce?: string }) {
  return (
    <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: CODE }} />
  );
}
