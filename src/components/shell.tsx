import Link from 'next/link';
export function Shell({ children, privateScreen = false, wide = false }: { children: React.ReactNode; privateScreen?: boolean; wide?: boolean }) {
  return <div className={`shell ${privateScreen ? 'private' : 'shared'}`}>
    <header className="site-header"><Link href="/" className="wordmark" aria-label="Kaafila home">Kaafila<span aria-hidden="true">.</span></Link>
      {privateScreen ? <span className="privacy-pill">only you</span> : <span className="header-note">A trip for everyone.</span>}</header>
    <main id="main" className={`content ${wide ? 'wide' : ''}`}>{children}</main>
    <footer className="site-footer">Private answers. One shared plan.</footer>
  </div>;
}
