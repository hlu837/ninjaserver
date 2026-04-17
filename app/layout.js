import './globals.css';
import { GradeAVerificationProvider } from './context/GradeAVerificationContext';

export const metadata = {
  title: 'Crystal Flow',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <GradeAVerificationProvider>{children}</GradeAVerificationProvider>
      </body>
    </html>
  );
}

