import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'File library · Graphon', description: 'A private home for your files, with search powered by Graphon.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
