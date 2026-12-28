import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import { AuthProvider } from './context/AuthContext';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <App />
          <Toaster
            position="top-right"
            containerStyle={{ top: 76, right: 16 }}
            toastOptions={{
              duration: 3500,
              style: {
                fontSize: '13px',
                fontWeight: 500,
                borderRadius: '12px',
                border: '1px solid #DDD4F8',
                boxShadow: '0 12px 32px -8px rgba(40,40,61,.14), 0 4px 12px -4px rgba(139,117,232,.10)',
                color: '#28283D',
                background: '#FFFFFF',
              },
              success: { iconTheme: { primary: '#229B73', secondary: '#FFFFFF' } },
              error: { iconTheme: { primary: '#DC5D72', secondary: '#FFFFFF' } },
            }}
          />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
