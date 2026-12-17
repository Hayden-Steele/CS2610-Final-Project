import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { HelpToggle } from './Help';

const NAV = [
  { to: '/', label: 'Today', end: true },
  { to: '/wardrobe', label: 'Wardrobe' },
  { to: '/rules', label: 'Rules' },
  { to: '/calendar', label: 'Calendar' },
  { to: '/schedule', label: 'Schedule' },
  { to: '/laundry', label: 'Laundry' },
  { to: '/settings', label: 'Settings' },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const nav = user?.isAdmin ? [...NAV, { to: '/admin', label: 'Admin' }] : NAV;

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-3 py-1.5 text-sm font-medium transition ${
      isActive ? 'bg-accent text-white' : 'text-stone-300 hover:bg-raised hover:text-stone-100'
    }`;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-black bg-header">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4">
          <NavLink to="/" className="flex items-center gap-2 font-semibold text-stone-100">
            <img src="/favicon.svg" alt="" className="h-7 w-7" />
            Outfit Planner
          </NavLink>
          <nav className="ml-4 hidden gap-1 md:flex">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={linkClass}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <HelpToggle className="ml-auto" />
          <div className="hidden items-center gap-3 md:flex">
            <span className="text-sm text-stone-400">{user?.displayName || user?.email}</span>
            <button
              className="btn-ghost"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
            >
              Log out
            </button>
          </div>
          <button className="btn-ghost md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            ☰
          </button>
        </div>
        {open && (
          <nav className="flex flex-col gap-1 border-t border-edge p-2 md:hidden" onClick={() => setOpen(false)}>
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={linkClass}>
                {n.label}
              </NavLink>
            ))}
            <button className="btn-ghost justify-start" onClick={() => logout().then(() => navigate('/login'))}>
              Log out
            </button>
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
