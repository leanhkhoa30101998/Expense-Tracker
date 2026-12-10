import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient } from '@/lib/query-client';
import { router } from './router';
import './styles/globals.css';
import './styles/brand.css';
import './styles/shell.css';
import './styles/calendar.css';
import './styles/transactions.css';
import './styles/categories.css';
import './styles/wallets.css';
import './styles/reports.css';
import './styles/overview.css';
import './styles/pwa.css';

const container = document.getElementById('root');
if (!container) throw new Error('Không tìm thấy phần tử root.');
const queryClient = createQueryClient();
createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
