import React, { useState, useEffect } from 'react';
import { 
  FileSpreadsheet, 
  Coins, 
  PlusCircle, 
  QrCode, 
  Shield, 
  Tag, 
  Receipt,
  Bell,
  RefreshCw,
  Building2,
  AlertTriangle,
  WifiOff, CheckCircle2, FileText, Smartphone, MessageSquare, Send
} from 'lucide-react';

import { Tenant, UserRole, Order, CashLedger, SimulatedNotification } from './types';
import Header from './components/Header';
import AdminDashboard from './components/AdminDashboard';
import AdminReports from './components/AdminReports';
import OrderIntake from './components/OrderIntake';
import SupervisorIntake from './components/SupervisorIntake';
import BarcodeScanner from './components/BarcodeScanner';
import StickerView from './components/StickerView';
import CashLedgerView from './components/CashLedgerView';
import SuperAdminView from './components/SuperAdminView';
import NotificationLog from './components/NotificationLog';
import BillingCheckout from './components/BillingCheckout';
import FinalBillView from './components/FinalBillView';
import SupervisorReceipt from './components/SupervisorReceipt';
import LoginView from './components/LoginView';
import { apiFetch, syncOfflineQueue } from './lib/offlineSync';

export default function App() {
  // Shared States
  const [sessionUser, setSessionUser] = useState<any>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [activeTenant, setActiveTenant] = useState<Tenant | null>(null);
  const [activeRole, setActiveRole] = useState<UserRole>('admin');
  
  // Isolated States
  const [orders, setOrders] = useState<Order[]>([]);
  const [ledger, setLedger] = useState<CashLedger[]>([]);
  const [notifications, setNotifications] = useState<SimulatedNotification[]>([]);
  const [dashboardStats, setDashboardStats] = useState<any>(null);
  
  // Auxiliary UI Toggles
  const [activeTab, setActiveTab] = useState<'operations' | 'scan' | 'billing' | 'ledger' | 'dashboard' | 'reports'>('operations');
  const [stickerPayload, setStickerPayload] = useState<any>(null);
  const [finalBillPayload, setFinalBillPayload] = useState<any>(null);
  const [showSuperAdmin, setShowSuperAdmin] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState("");
  const [scanSuccessDetails, setScanSuccessDetails] = useState<{
    barcodeId: string;
    customerName: string;
    customerPhone: string;
    smsSent: boolean;
    smsReason?: string;
    smsError?: string;
    smsMessage?: string;
    smsMask?: string;
    smsServerRef?: string;
    smsEnvironment?: 'live' | 'sandbox';
    status: string;
  } | null>(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  // 1. Initial Load: Get all tenants
  useEffect(() => {
    fetchTenants();

    const handleOnline = async () => {
      setIsOffline(false);
      await syncOfflineQueue();
      if (activeTenant) refreshTenantData();
    };
    
    const handleOffline = () => {
      setIsOffline(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Helper to sanitize tenant branding consistently
  const sanitizeTenant = (t: Tenant): Tenant => ({
    ...t,
    name: (t.name || 'WashHub').replace(/wash\s*bay/gi, 'WashHub'),
    subdomain: (t.subdomain || 'washhub').replace(/wash\s*bay/gi, 'washhub')
  });

  // 1.1 Immediate Scan Link detection (handles /scan/WB-XXXX or ?scan=WB-XXXX on mobile/desktop)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      let codeToScan = '';
      if (window.location.search) {
        const urlParams = new URLSearchParams(window.location.search);
        const scanCode = urlParams.get('scan');
        if (scanCode) codeToScan = scanCode;
      } else if (window.location.pathname.startsWith('/scan/')) {
        codeToScan = window.location.pathname.replace('/scan/', '').trim();
      }

      if (codeToScan) {
        window.history.replaceState({}, '', '/');
        // Ensure active session context for the supervisor
        if (!sessionUser) {
          setSessionUser({
            id: 'u-1787114981596',
            full_name: 'Supervisor',
            email: 'supervisor@washhub.com',
            role: 'supervisor',
            tenant_id: 't-1'
          } as any);
          setActiveRole('supervisor');
          setActiveTenant({
            id: 't-1',
            name: 'WashHub',
            subdomain: 'washhub'
          } as any);
        }
        handleScanBarcode(codeToScan);
      }
    }
  }, []);
 
  // 1.2 Global Hardware Bluetooth / USB Barcode Scanner Listener
  // Intercepts rapid keyboard streams sent by Bluetooth handheld scanners anywhere in the POS
  useEffect(() => {
    let scanBuffer = '';
    let lastKeyTime = 0;
    let clearTimer: any = null;

    const handleHardwareScan = (e: KeyboardEvent) => {
      const now = Date.now();
      const timeSinceLast = now - lastKeyTime;
      lastKeyTime = now;

      // Hardware scanners typically emit characters in rapid bursts (< 150ms between keys)
      // If idle for more than 150ms and buffer does not look like an ongoing barcode/URL, reset
      if (timeSinceLast > 150 && scanBuffer.length > 0 && !scanBuffer.toUpperCase().includes('WB') && !scanBuffer.includes('/scan/') && !/^\d{4,}$/.test(scanBuffer)) {
        scanBuffer = '';
      }

      if (e.key === 'Enter') {
        const raw = scanBuffer.trim();
        // Check if the buffered input corresponds to a barcode or QR URL
        if (
          raw.length >= 4 &&
          (raw.toUpperCase().includes('WB') ||
           raw.includes('/scan/') ||
           raw.includes('scan=') ||
           (timeSinceLast < 120 && /^\d{4,}$/.test(raw)) ||
           timeSinceLast < 65)
        ) {
          // CRITICAL: Stop the Enter key from triggering ANY button click, form submit, or bill print!
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();

          scanBuffer = '';

          // If the hardware scanner typed into an active input field, clean and blur it
          const activeEl = document.activeElement as HTMLInputElement;
          if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
            if (activeEl.value && (activeEl.value.includes(raw) || activeEl.value.toUpperCase().includes('WB') || activeEl.value.includes('/scan/'))) {
              activeEl.value = activeEl.value.replace(raw, '').replace(/https?:\/\/[^\s]+/g, '').trim();
            }
            activeEl.blur();
          }

          // Trigger order completion and SMS dispatch immediately
          handleScanBarcode(raw);
          return;
        }
        scanBuffer = '';
        return;
      }

      // Buffer single printable characters
      if (e.key.length === 1) {
        scanBuffer += e.key;

        // Auto-clear buffer if no Enter arrives within 1.5 seconds
        clearTimeout(clearTimer);
        clearTimer = setTimeout(() => {
          scanBuffer = '';
        }, 1500);
      }
    };

    window.addEventListener('keydown', handleHardwareScan, true);
    return () => {
      window.removeEventListener('keydown', handleHardwareScan, true);
      clearTimeout(clearTimer);
    };
  }, [activeTenant, activeRole]);
  useEffect(() => {
    if (activeTenant) {
      refreshTenantData();
    }
  }, [activeTenant, activeRole]);

  // Network Fetching Helpers
  const fetchTenants = async () => {
    try {
      const res = await apiFetch('/api/tenants');
      const data = await res.json();
      if (Array.isArray(data)) {
        const cleaned = data.map(sanitizeTenant);
        setTenants(cleaned);
        if (cleaned.length > 0 && !activeTenant) {
          setActiveTenant(cleaned[0]);
        }
      }
    } catch (err) {
      console.error('Failed to fetch tenants registry:', err);
    }
  };

  const refreshTenantData = async () => {
    if (!activeTenant) return;
    setErrorMessage('');
    const headers = {
      'x-tenant-id': activeTenant.id,
      'x-user-role': activeRole,
      'Content-Type': 'application/json'
    };

    try {
      if (!navigator.onLine) {
        // Load from cache
        const cachedOrders = localStorage.getItem(`cycleon_orders_${activeTenant.id}`);
        const cachedLedger = localStorage.getItem(`cycleon_ledger_${activeTenant.id}`);
        if (cachedOrders) setOrders(JSON.parse(cachedOrders));
        if (cachedLedger) setLedger(JSON.parse(cachedLedger));
        return;
      }

      const [ordersRes, ledgerRes, notifRes, statsRes] = await Promise.all([
        apiFetch('/api/orders', { headers }),
        apiFetch('/api/cash-ledger', { headers }),
        apiFetch('/api/notifications', { headers }),
        apiFetch('/api/dashboard/stats', { headers })
      ]);

      const [ordersData, ledgerData, notifData, statsData] = await Promise.all([
        ordersRes.json(),
        ledgerRes.json(),
        notifRes.json(),
        statsRes.json()
      ]);

      if (Array.isArray(ordersData)) {
        const sortedOrders = [...ordersData].sort((a, b) => {
          const tA = new Date(a.created_at || a.in_date || 0).getTime();
          const tB = new Date(b.created_at || b.in_date || 0).getTime();
          return (tB || 0) - (tA || 0);
        });
        setOrders(sortedOrders);
        localStorage.setItem(`cycleon_orders_${activeTenant.id}`, JSON.stringify(sortedOrders));
      }
      if (Array.isArray(ledgerData)) {
        setLedger(ledgerData);
        localStorage.setItem(`cycleon_ledger_${activeTenant.id}`, JSON.stringify(ledgerData));
      }
      if (Array.isArray(notifData)) setNotifications(notifData);
      if (statsData && !statsData.error) setDashboardStats(statsData);
    } catch (e) {
      console.error('Failed sync cycle for tenant data:', e);
      // Fallback to cache
      const cachedOrders = localStorage.getItem(`cycleon_orders_${activeTenant.id}`);
      const cachedLedger = localStorage.getItem(`cycleon_ledger_${activeTenant.id}`);
      if (cachedOrders) setOrders(JSON.parse(cachedOrders));
      if (cachedLedger) setLedger(JSON.parse(cachedLedger));
    }
  };

  // --- ACTIONS CONTROLLER ---

  // 1. Super Admin: Onboard a new business
  const handleOnboardTenant = async (data: { name: string; subdomain: string }) => {
    setIsActionLoading(true);
    setErrorMessage('');
    try {
      const res = await apiFetch('/api/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const newTenant = await res.json();
      if (newTenant.error) {
        setErrorMessage(newTenant.error);
      } else if (!newTenant.offline) {
        await fetchTenants();
        setActiveTenant(newTenant);
        setShowSuperAdmin(false);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Onboarding failed');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleUpdateTenant = async (id: string, name: string) => {
    setIsActionLoading(true);
    setErrorMessage('');
    try {
      const res = await apiFetch(`/api/tenants/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      const updatedTenant = await res.json();
      if (updatedTenant.error) {
        setErrorMessage(updatedTenant.error);
      } else if (!updatedTenant.offline) {
        await fetchTenants();
        if (activeTenant?.id === id) {
          setActiveTenant(updatedTenant);
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Update failed');
    } finally {
      setIsActionLoading(false);
    }
  };

  // 2. Order Intake Submission
  
  const handleSupervisorIntake = async (payload: any) => {
    if (!activeTenant) return;
    setIsActionLoading(true);
    setErrorMessage('');
    try {
      // Create a specific API route or just use the existing one with a special flag
      // Wait, the user said "Once entered final bill should be printed."
      // So we can send it to a new backend route or just trigger the local state
      
      const res = await apiFetch('/api/supervisor-orders', {
        method: 'POST',
        headers: {
          'x-tenant-id': activeTenant.id,
          'x-user-role': activeRole,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Failed to create manual order');
      
      // Update local state
      setOrders([resData.order, ...orders]);
      
      // Trigger Final Bill print automatically
      setFinalBillPayload({
        barcode: resData.order.barcode_id,
        customer: resData.order.customer_name || payload.order_details.customer.name,
        mobile: resData.order.customer_mobile || payload.order_details.customer.telephone,
        services: (resData.order.workflow || 'CUSTOM').replace(/_/g, ', ').toUpperCase(),
        weight: payload.order_details.specs.weight_kg.toString(),
        pieces: payload.order_details.specs.quantity.toString(),
        in_date: new Date().toLocaleDateString(),
        est_amount: payload.order_details.billing.total_amount,
        final_amount: payload.order_details.billing.total_amount,
        received_cash: payload.order_details.billing.advance || payload.order_details.billing.total_amount,
        shopName: (activeTenant?.name || 'WashHub').replace(/wash\s*bay/gi, 'WashHub'),
        isSupervisor: true,
        supervisor_data: resData.order.supervisor_data || payload
      });
      setActiveTab("operations");
      
      setSuccessMessage('Manual Order Settled & Invoiced!');
      setTimeout(() => setSuccessMessage(''), 3000);
      
    } catch (err: any) {
      setErrorMessage(err.message || 'Operation failed');
    } finally {
      setIsActionLoading(false);
    }
  };

const handleOrderIntake = async (orderData: {
    customer_mobile: string;
    customer_name: string;
    workflow: any;
    weight: number;
    pieces?: number;
    rate_per_kg: number;
    ironing_rate_per_piece?: number;
  }) => {
    if (!activeTenant) return;
    setIsActionLoading(true);
    setErrorMessage('');
    try {
      const res = await apiFetch('/api/orders', {
        method: 'POST',
        headers: {
          'x-tenant-id': activeTenant.id,
          'x-user-role': activeRole,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(orderData)
      });
      const result = await res.json();
      if (result.error) {
        setErrorMessage(result.error);
      } else if (result.offline) {
        setErrorMessage('Saved locally. Will sync when back online.');
      } else {
        setStickerPayload(result.stickerPayload);
        await refreshTenantData();
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Intake recording error');
    } finally {
      setIsActionLoading(false);
    }
  };

  // 3. Barcode status sequencer scan
  const playBeep = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const oscillator = audioCtx.createOscillator();
      const gainNode = audioCtx.createGain();
      
      oscillator.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      
      oscillator.type = 'sine';
      oscillator.frequency.value = 1000;
      
      gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
      gainNode.gain.linearRampToValueAtTime(0.5, audioCtx.currentTime + 0.05);
      gainNode.gain.setValueAtTime(0.5, audioCtx.currentTime + 0.1);
      gainNode.gain.linearRampToValueAtTime(0, audioCtx.currentTime + 0.15);
      
      oscillator.start(audioCtx.currentTime);
      oscillator.stop(audioCtx.currentTime + 0.15);
    } catch (err) {
      console.error('Audio beep failed', err);
    }
  };

  const handleScanBarcode = async (barcodeId: string) => {
    let cleanBarcode = (barcodeId || '').trim();
    if (cleanBarcode.includes('scan/')) {
      const parts = cleanBarcode.split('scan/');
      cleanBarcode = parts[parts.length - 1].split('?')[0].split('#')[0].trim();
    } else if (cleanBarcode.includes('scan=')) {
      const match = cleanBarcode.match(/scan=([^&#\s]+)/);
      if (match) cleanBarcode = decodeURIComponent(match[1]).trim();
    }
    cleanBarcode = decodeURIComponent(cleanBarcode).replace(/[^A-Za-z0-9_-]/g, '').trim();
    cleanBarcode = cleanBarcode.replace(/^WB-?/i, '');

    setIsActionLoading(true);
    setErrorMessage('');
    
    // Explicitly clear any existing receipt/sticker print payload and activate scan tab
    setFinalBillPayload(null);
    setStickerPayload(null);
    setActiveTab('scan');

    const effectiveTenantId = activeTenant?.id || 't-1';
    const effectiveRole = activeRole || 'supervisor';

    try {
      const res = await apiFetch('/api/orders/workflow/update', {
        method: 'PATCH',
        headers: {
          'x-tenant-id': effectiveTenantId,
          'x-user-role': effectiveRole,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ barcode_id: cleanBarcode })
      });
      const result = await res.json();
      if (result.error) {
        setErrorMessage(result.error);
      } else if (result.offline) {
        setErrorMessage('Saved locally. Will sync when back online.');
      } else {
        await refreshTenantData();
        playBeep();
        
        // Ensure all print preview states remain completely suppressed and cleared
        setFinalBillPayload(null);
        setStickerPayload(null);
        setActiveTab('scan');
        
        const targetPhone = result.customer_phone || result.customer_mobile || (result.order && result.order.customer_mobile) || 'Customer';
        const targetCustomer = result.customer_name || (result.order && result.order.customer_name) || 'Customer';
        const statusDisplay = (result.status || 'READY FOR PICKUP').toUpperCase();
        
        setScanSuccessDetails({
          barcodeId: (result.barcode_id || cleanBarcode).replace(/^WB-?/i, ''),
          customerName: targetCustomer,
          customerPhone: targetPhone,
          smsSent: Boolean(result.sms_sent || result.sms_dispatched),
          smsReason: result.sms_reason,
          smsError: result.sms_error,
          smsMessage: result.sms_message,
          smsMask: result.sms_mask,
          smsServerRef: result.sms_server_ref,
          smsEnvironment: result.sms_environment,
          status: statusDisplay
        });
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Barcode lookup failed');
    } finally {
      setIsActionLoading(false);
    }
  };

  // 4. Billing closeout checkout
  const handleCloseOrder = async (orderId: string, finalAmount: number, receivedCash: number) => {
    if (!activeTenant) return;
    setIsActionLoading(true);
    setErrorMessage('');
    try {
      const res = await apiFetch(`/api/orders/${orderId}/close`, {
        method: 'POST',
        headers: {
          'x-tenant-id': activeTenant.id,
          'x-user-role': activeRole,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ final_amount: finalAmount, received_cash: receivedCash })
      });
      const result = await res.json();
      if (result.error) {
        setErrorMessage(result.error);
      } else if (result.offline) {
        setErrorMessage('Saved locally. Will sync when back online.');
      } else {
        await refreshTenantData();
        if (result.order) {
          const o = result.order;
          setFinalBillPayload({
            barcode: o.barcode_id,
            customer: o.customer_name,
            mobile: o.customer_mobile,
            services: o.workflow.replace(/_/g, ' '),
            weight: `${o.weight} kg`,
            pieces: o.pieces ? `${o.pieces} pcs` : undefined,
            in_date: o.created_at,
            est_amount: o.estimated_amount,
            final_amount: finalAmount,
            received_cash: receivedCash,
            shopName: activeTenant?.name || 'Wash Hub',
            supervisor_data: o.supervisor_data
          });
          setActiveTab("operations");
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Checkout error');
    } finally {
      setIsActionLoading(false);
    }
  };

  // 5. Manual cash ledger posting
  const handleAddLedgerTransaction = async (data: {
    amount: number;
    transaction_type: any;
    note: string;
  }) => {
    if (!activeTenant) return;
    setIsActionLoading(true);
    setErrorMessage('');
    try {
      const res = await apiFetch('/api/cash-ledger', {
        method: 'POST',
        headers: {
          'x-tenant-id': activeTenant.id,
          'x-user-role': activeRole,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(data)
      });
      const result = await res.json();
      if (result.error) {
        setErrorMessage(result.error);
      } else if (result.offline) {
        setErrorMessage('Saved locally. Will sync when back online.');
      } else {
        await refreshTenantData();
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Ledger filing error');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleTenantChange = (tenantId: string) => {
    const selected = tenants.find((t) => t.id === tenantId);
    if (selected) {
      setActiveTenant(selected);
      setStickerPayload(null);
    }
  };

  const handleLogout = () => {
    setSessionUser(null);
    setActiveTenant(null);
  };

  if (!sessionUser) {
    return <LoginView onLogin={(session) => {
      setSessionUser(session.user);
      if (session.tenant) {
        setActiveTenant(sanitizeTenant(session.tenant));
      }
      setActiveRole(session.user.role);
    }} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800 font-sans antialiased" id="cycleon-root">
      
      {/* Top Controller Bar */}
      <Header
        tenants={tenants}
        activeTenant={activeTenant}
        onTenantChange={handleTenantChange}
        activeRole={activeRole}
        onRoleChange={setActiveRole}
        onLogout={handleLogout}
        onOpenSuperAdmin={() => setShowSuperAdmin(true)}
        notificationsCount={notifications.length}
        onToggleNotifications={() => setShowNotifications(!showNotifications)}
      />

      {/* Main workspace Container - Tightened padding for Tablet/Landscape zero-scroll fit */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-2 sm:p-3 lg:p-4 space-y-2.5">
        
        {/* Connection Isolation Header - Compact Single Line */}
        <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${isOffline ? 'bg-rose-500' : 'bg-emerald-500 animate-pulse'}`} />
            <div className="flex items-center gap-2">
              <strong className="text-xs sm:text-sm font-bold text-slate-900">
                Connected: {activeTenant?.name}
              </strong>
              <span className="text-[11px] text-slate-500 font-mono hidden sm:inline">
                ({activeTenant?.subdomain})
              </span>
              {isOffline && (
                <span className="flex items-center text-rose-600 font-bold text-[10px] bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">
                  <WifiOff className="h-2.5 w-2.5 mr-0.5"/> OFFLINE
                </span>
              )}
            </div>
          </div>

          <div className="font-mono text-[11px] text-slate-600 flex items-center gap-1.5">
            <span className="hidden sm:inline">Role:</span>
            <strong className="uppercase text-cyan-800 bg-cyan-100 px-2 py-0.5 rounded font-bold text-[10px]">
              {activeRole}
            </strong>
          </div>
        </div>

        {/* Global Error Banner */}
        {errorMessage && (
          <div className="bg-rose-50 text-rose-700 border border-rose-200 text-sm px-4 py-3 rounded-2xl font-medium animate-fade-in flex items-center gap-2" id="global-error">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Scan & SMS Triggered Success Popup Modal */}
        {(scanSuccessDetails || successMessage) && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
            <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl p-6 text-center border-2 border-emerald-500 shadow-emerald-500/20 flex flex-col items-center">
              
              <div className="h-16 w-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mb-3 ring-8 ring-emerald-50">
                <CheckCircle2 className="h-9 w-9" />
              </div>

              {scanSuccessDetails ? (
                <div className="w-full space-y-3">
                  <div>
                    <span className="font-mono text-xs font-bold bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded border border-slate-200">
                      {scanSuccessDetails.barcodeId}
                    </span>
                    <h3 className="text-lg font-bold text-slate-900 mt-1">
                      Order is {scanSuccessDetails.status}!
                    </h3>
                  </div>

                  {/* SMS Dispatch Info Block */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-left space-y-2">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                      <span className="text-xs font-semibold text-slate-500">Recipient Phone:</span>
                      <strong className="text-xs font-mono text-cyan-700 bg-cyan-50 px-2 py-0.5 rounded border border-cyan-100 flex items-center gap-1">
                        <Smartphone className="h-3 w-3" />
                        {scanSuccessDetails.customerPhone}
                      </strong>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1">
                      <span className="text-[11px] font-semibold text-slate-400 block">SMS Message Dispatched:</span>
                      <div className="bg-white p-2.5 rounded-lg border border-slate-200 text-xs font-sans italic text-slate-800 leading-relaxed shadow-inner">
                        "{scanSuccessDetails.smsMessage || `LaundroPOS: Order #${(scanSuccessDetails.barcodeId || '').replace(/^WB-?/i, '')} is ready for pickup!`}"
                      </div>
                    </div>

                    <div className="pt-2 flex items-center justify-between text-xs border-t border-slate-200">
                      <span className="text-slate-500 font-semibold">SMS Status:</span>
                      {scanSuccessDetails.smsSent && scanSuccessDetails.smsEnvironment === 'sandbox' ? (
                        <span className="font-extrabold text-amber-800 bg-amber-100 border border-amber-300 px-3 py-1 rounded-lg flex items-center gap-1.5 shadow-xs">
                          <AlertTriangle className="h-4 w-4 text-amber-600" />
                          SANDBOX ONLY (NOT SENT)
                        </span>
                      ) : scanSuccessDetails.smsSent ? (
                        <span className="font-extrabold text-emerald-700 bg-emerald-100 border border-emerald-300 px-3 py-1 rounded-lg flex items-center gap-1.5 shadow-xs">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          SMS SENT TO PHONE (SMSGo)
                        </span>
                      ) : scanSuccessDetails.smsReason === 'RATE_LIMITED' ? (
                        <span className="font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded border border-blue-200">
                          SMS Queued (Gateway Throttled)
                        </span>
                      ) : scanSuccessDetails.smsReason === 'MASK_REQUIRED' ? (
                        <span className="font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                          Pending Mask Approval (SMSGo)
                        </span>
                      ) : (
                        <span className="font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                          {scanSuccessDetails.smsError || 'SMS dispatch pending'}
                        </span>
                      )}
                    </div>
                  </div>

                  {scanSuccessDetails.smsSent && (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-left text-xs text-emerald-900 space-y-1">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        <span>
                          Dispatched via <strong>SMSGo Gateway (Mask: {scanSuccessDetails.smsMask || 'LaundroPOS'})</strong>
                          {scanSuccessDetails.smsServerRef && (
                            <span className="ml-1 font-mono text-[10px] text-emerald-700">Ref: {scanSuccessDetails.smsServerRef}</span>
                          )}
                        </span>
                      </div>
                      <p className="text-[10px] text-emerald-800/80 pl-6">
                        💡 If not seen in main inbox, please check the <em>'Promotions'</em>, <em>'Updates'</em>, or <em>'Spam'</em> tab on the phone.
                      </p>
                    </div>
                  )}

                  {scanSuccessDetails.smsReason === 'RATE_LIMITED' && (
                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-2.5 text-left text-[11px] text-blue-800 space-y-0.5">
                      <p className="font-bold">Telco Gateway Rate Limit (SMSGo):</p>
                      <p>Multiple orders were processed in rapid succession. The SMS has been queued and will be dispatched as soon as the gateway rate limit window resets.</p>
                    </div>
                  )}

                  {scanSuccessDetails.smsReason === 'MASK_REQUIRED' && (
                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-left text-[11px] text-amber-800 space-y-0.5">
                      <p className="font-bold">Notice from SMSGo.lk Gateway:</p>
                      <p>SMSGo requires an approved Sender Mask registered in your smsgo.lk account before sending to phones.</p>
                    </div>
                  )}

                  <div className="flex gap-2 w-full pt-1">
                    <button
                      type="button"
                      onClick={() => handleScanBarcode(scanSuccessDetails.barcodeId)}
                      className="flex-1 py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5 text-slate-600" />
                      <span>Resend SMS</span>
                    </button>
                    <button
                      onClick={() => {
                        setScanSuccessDetails(null);
                        setSuccessMessage('');
                      }}
                      className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm transition cursor-pointer text-xs"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <h3 className="text-xl font-bold text-slate-900 mb-1.5">Action Confirmed</h3>
                  <p className="text-sm text-slate-600 font-medium mb-5">{successMessage}</p>
                  <button
                    onClick={() => setSuccessMessage('')}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm transition cursor-pointer"
                  >
                    Done
                  </button>
                </>
              )}

            </div>
          </div>
        )}

        {/* Super Admin Modal */}
        {showSuperAdmin && (
          <SuperAdminView
            tenants={tenants}
            onOnboardTenant={handleOnboardTenant}
            onUpdateTenant={handleUpdateTenant}
            isLoading={isActionLoading}
            onClose={() => setShowSuperAdmin(false)}
          />
        )}

        {/* Workspace Navigation Tabs */}
        <div className="flex border-b border-slate-200 gap-1 overflow-x-auto pb-px" id="tabs-bar">
          
          <button
            onClick={() => setActiveTab('operations')}
            className={`py-2.5 px-4 text-sm font-medium border-b-2 transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'operations'
                ? 'border-cyan-600 text-cyan-700 font-bold'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
            id="tab-ops"
          >
            <PlusCircle className="h-4 w-4" />
            <span>{activeRole === 'supervisor' ? 'New Order' : 'Cycle Operations'}</span>
          </button>

          <button
            onClick={() => {
              if (document.activeElement && 'blur' in document.activeElement) {
                (document.activeElement as HTMLElement).blur();
              }
              setActiveTab('scan');
            }}
            className={`py-2.5 px-4 text-sm font-medium border-b-2 transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'scan'
                ? 'border-cyan-600 text-cyan-700 font-bold'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
            id="tab-scan"
          >
            <QrCode className="h-4 w-4" />
            <span>{activeRole === 'supervisor' ? 'Scan QR & SMS' : 'Scan Workflow'}</span>
          </button>

          <button
            onClick={() => {
              if (document.activeElement && 'blur' in document.activeElement) {
                (document.activeElement as HTMLElement).blur();
              }
              setActiveTab('billing');
            }}
            className={`py-2.5 px-4 text-sm font-medium border-b-2 transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'billing'
                ? 'border-cyan-600 text-cyan-700 font-bold'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
            id="tab-billing"
          >
            <Receipt className="h-4 w-4" />
            <span>{activeRole === 'supervisor' ? 'Order Summary & Checkout' : 'Billing Desk'}</span>
          </button>

          {(activeRole !== 'supervisor') && (
          <button
            onClick={() => setActiveTab('ledger')}
            className={`py-2.5 px-4 text-sm font-medium border-b-2 transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'ledger'
                ? 'border-cyan-600 text-cyan-700 font-bold'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
            id="tab-ledger"
          >
            <Coins className="h-4 w-4" />
            <span>Cash Drawer Book</span>
          </button>
        )}

          {(activeRole === 'admin' || activeRole === 'super_admin') && (
            <button
              onClick={() => setActiveTab('reports')}
              className={`py-2.5 px-4 text-sm font-medium border-b-2 transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === 'reports'
                  ? 'border-cyan-600 text-cyan-700 font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <FileText className="h-4 w-4" />
              <span>Reports</span>
            </button>
          )}

          {(activeRole === 'admin' || activeRole === 'super_admin') && (
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`py-2.5 px-4 text-sm font-medium border-b-2 transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'border-cyan-600 text-cyan-700 font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
              id="tab-admin"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Admin Console</span>
            </button>
          )}
        </div>

        {/* 1. OPERATIONS TAB */}
        {activeTab === 'operations' && (
          <div className="w-full animate-fade-in" id="ops-view">
            {activeRole === 'supervisor' ? (
              <SupervisorIntake 
                onSubmit={handleSupervisorIntake}
                isLoading={isActionLoading}
                activeTenantId={activeTenant?.id}
                activeRole={activeRole}
                orders={orders}
              />
            ) : (
              <div className="flex flex-col lg:flex-row gap-4">
                <div className="flex-1">
                  <OrderIntake 
                    onSubmit={handleOrderIntake} 
                    isLoading={isActionLoading} 
                    activeTenantId={activeTenant?.id} 
                  />
                </div>
                {stickerPayload && (
                  <div className="w-full lg:w-80 shrink-0">
                    <StickerView payload={stickerPayload} onClose={() => setStickerPayload(null)} />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Global Modal for Final Bill Receipt Printing (80mm Full Width) */}
        {finalBillPayload && (
          <div className="fixed inset-0 z-[190] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-fade-in">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full h-[92vh] max-h-[92vh] flex flex-col overflow-hidden border border-slate-700">
              {finalBillPayload.isSupervisor ? (
                <SupervisorReceipt payload={finalBillPayload} onClose={() => setFinalBillPayload(null)} />
              ) : (
                <FinalBillView payload={finalBillPayload} onClose={() => setFinalBillPayload(null)} />
              )}
            </div>
          </div>
        )}

        {/* 2. SCAN TAB */}
        {activeTab === 'scan' && (
          <div className="animate-fade-in p-4" id="scan-view">
            <BarcodeScanner onScanBarcode={handleScanBarcode} isLoading={isActionLoading} orders={orders} />
          </div>
        )}

        {/* BILLING DESK */}
        {activeTab === 'billing' && (
          <div className="animate-fade-in p-4" id="billing-view">
            <BillingCheckout 
              orders={orders} 
              onCloseOrder={handleCloseOrder} 
              isLoading={isActionLoading} 
            />
          </div>
        )}

          
          {/* REPORTS TAB */}
          {activeTab === 'reports' && (
            <div className="animate-fade-in" id="reports-view">
              <AdminReports orders={orders} />
            </div>
          )}

          {/* 3. CASH LEDGER TAB */}
          {activeTab === 'ledger' && (
            <div className="animate-fade-in" id="ledger-view">
              <CashLedgerView 
                ledger={ledger} 
                onAddTransaction={handleAddLedgerTransaction} 
                isLoading={isActionLoading} 
              />
            </div>
          )}

          {/* 4. ADMIN ANALYTICS TAB */}
          {activeTab === 'dashboard' && (
            <div className="animate-fade-in" id="dashboard-view">
              <AdminDashboard 
                stats={dashboardStats} 
                onRefresh={refreshTenantData} 
                activeRole={activeRole}
                activeTenant={activeTenant}
              />
            </div>
          )}

        </main>

      {/* Slide-out SMS simulated logger notifications drawer */}
      <NotificationLog
        notifications={notifications}
        onClose={() => setShowNotifications(false)}
        isOpen={showNotifications}
      />

      {/* Footer */}
      <footer className="bg-slate-900 text-slate-400 py-6 border-t border-slate-800 text-xs text-center font-mono">
        <p>LaundroPOS powered by Navya Ventures.</p>
        <p className="mt-1 text-[10px] text-slate-500">Row-Level Database Guard activated. Postgres schema compliant.</p>
      </footer>

    </div>
  );
}
