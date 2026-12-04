import React, { useState, useEffect } from 'react';
import { Printer, Check, Bluetooth, Tag, ReceiptText, FileText, Wifi, Zap } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { printHtml } from '../lib/printUtils';
import { printDirectBluetooth, printDirectRawBT, printDirectRawBTBoth, isWebBluetoothSupported, buildEscPosPayload } from '../lib/bluetoothPrint';
import { getSavedNetworkPrinter, sendEscPosToNetworkPrinter, NetworkPrinterConfig } from '../lib/networkPrint';
import NetworkPrinterModal from './NetworkPrinterModal';

interface FinalBillPayload {
  barcode: string;
  customer: string;
  mobile: string;
  services: string;
  weight: string;
  pieces?: string;
  in_date: string;
  est_amount: number;
  final_amount: number;
  received_cash: number;
  shopName?: string;
  isSupervisor?: boolean;
  packaging?: string;
  hangerQty?: number;
  supervisor_data?: any;
}

interface FinalBillViewProps {
  payload: FinalBillPayload | null;
  onClose: () => void;
  inline?: boolean;
}

export default function FinalBillView({ payload, onClose, inline }: FinalBillViewProps) {
  const [activePreviewTab, setActivePreviewTab] = useState<'customer' | 'vendor'>('customer');
  const [showNetworkModal, setShowNetworkModal] = useState(false);
  const [networkPrinter, setNetworkPrinter] = useState<NetworkPrinterConfig | null>(null);
  const [btStatus, setBtStatus] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [cutterFeedMm, setCutterFeedMm] = useState<number>(75);
  const [printZoomScale, setPrintZoomScale] = useState<number>(1.15);

  useEffect(() => {
    const saved = getSavedNetworkPrinter();
    if (saved) setNetworkPrinter(saved);
  }, []);

  if (!payload) return null;

  const billNumber = payload.barcode ? payload.barcode.replace(/^WB-?/i, '') : '1025';
  const shopPhone = '011 3041630, 011 2735490';
  const changeDue = Math.max(0, payload.received_cash - payload.final_amount);
  const balanceDue = Math.max(0, payload.final_amount - payload.received_cash);

  // Extract supervisor order details if available
  const supDetails = payload.supervisor_data?.order_details || payload.supervisor_data;
  const supServices = supDetails?.services;
  const supSpecs = supDetails?.specs;
  const supBilling = supDetails?.billing;

  // Determine services strictly based on supervisor data if present, or payload.services
  const hasWashDry = Boolean(
    supServices?.wash_dry ||
    (supBilling?.wash_dry_amount && supBilling.wash_dry_amount > 0)
  );

  const hasWash = Boolean(
    !hasWashDry && (supServices 
      ? Boolean(supServices.wash) 
      : (!payload.services || payload.services.toLowerCase().includes('wash')))
  );

  const hasDry = Boolean(
    !hasWashDry && (supServices 
      ? Boolean(supServices.dry) 
      : Boolean(payload.services && payload.services.toLowerCase().includes('dry')))
  );

  const hasIron = supServices 
    ? Boolean(supServices.iron) 
    : Boolean(payload.services && payload.services.toLowerCase().includes('iron'));

  const hasDC = supServices 
    ? Boolean(supServices.dc) 
    : Boolean(payload.services && (payload.services.toLowerCase().includes('dc') || payload.services.toLowerCase().includes('dry clean')));

  // Packaging selection (Fold vs Hanger) - strictly based on selection, never default to fold
  const isFold = supSpecs?.packaging === 'fold' || (payload as any).packaging === 'fold';
  const isHanger = supSpecs?.packaging === 'hanger' || (payload as any).packaging === 'hanger';
  const hangerQty = supSpecs?.hanger_given_qty ?? (payload as any).hangerQty ?? 0;

  const formattedDate = new Date(payload.in_date || Date.now()).toLocaleDateString('en-GB');
  const formattedTime = new Date(payload.in_date || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // Build ESC/POS Payload data object
  const getEscPosData = (forVendor: boolean) => ({
    shopName: (payload.shopName?.replace(/wash\s*bay/gi, 'WashHub') || 'WashHub').toUpperCase(),
    phone: shopPhone,
    billNumber,
    isVendorCopy: forVendor,
    hasIron,
    hasDC,
    date: formattedDate,
    customerName: payload.customer,
    customerPhone: payload.mobile,
    weight: payload.weight,
    pieces: payload.pieces,
    totalAmount: payload.final_amount.toFixed(2),
    advanceAmount: payload.received_cash.toFixed(2),
    balanceAmount: balanceDue.toFixed(2),
    barcode: billNumber
  });

  // Direct Network (LAN/Wi-Fi TCP) Print Handler
  const handleNetworkPrint = async (forVendor: boolean) => {
    if (!networkPrinter || !networkPrinter.ip_address) {
      setShowNetworkModal(true);
      return;
    }

    setIsPrinting(true);
    setBtStatus(`Sending ${forVendor ? 'Vendor' : 'Customer'} slip to ${networkPrinter.ip_address}...`);

    try {
      const escPosData = getEscPosData(forVendor);
      const rawBytes = buildEscPosPayload(escPosData);
      const res = await sendEscPosToNetworkPrinter(
        networkPrinter.ip_address,
        networkPrinter.port || 9100,
        rawBytes
      );

      if (res.success) {
        setBtStatus(`✓ Network print dispatched to ${networkPrinter.ip_address}!`);
        setTimeout(() => setBtStatus(null), 4000);
      } else {
        setBtStatus(`Notice: ${res.message}`);
        setTimeout(() => setBtStatus(null), 6000);
      }
    } catch (err: any) {
      setBtStatus(`Print failed: ${err.message}`);
      setTimeout(() => setBtStatus(null), 6000);
    } finally {
      setIsPrinting(false);
    }
  };

  const handleNetworkPrintBoth = async () => {
    if (!networkPrinter || !networkPrinter.ip_address) {
      setShowNetworkModal(true);
      return;
    }
    setIsPrinting(true);
    setBtStatus(`Sending Customer & Vendor slips to ${networkPrinter.ip_address}...`);

    try {
      const customerBytes = buildEscPosPayload(getEscPosData(false));
      const vendorBytes = buildEscPosPayload(getEscPosData(true));
      const merged = new Uint8Array(customerBytes.length + vendorBytes.length);
      merged.set(customerBytes, 0);
      merged.set(vendorBytes, customerBytes.length);

      const res = await sendEscPosToNetworkPrinter(
        networkPrinter.ip_address,
        networkPrinter.port || 9100,
        merged
      );

      if (res.success) {
        setBtStatus(`✓ Both slips dispatched to network printer!`);
        setTimeout(() => setBtStatus(null), 4000);
      } else {
        setBtStatus(`Notice: ${res.message}`);
        setTimeout(() => setBtStatus(null), 6000);
      }
    } catch (err: any) {
      setBtStatus(`Print failed: ${err.message}`);
      setTimeout(() => setBtStatus(null), 6000);
    } finally {
      setIsPrinting(false);
    }
  };

  // Print Handlers with configurable spread zoomScale
  const handlePrintBoth = () => {
    if (networkPrinter?.ip_address) {
      handleNetworkPrintBoth();
      return;
    }
    const el = document.getElementById('final-bill-both-print');
    if (el) printHtml(el.innerHTML, `Final Bill - ${billNumber}`, printZoomScale);
  };

  const handlePrintCustomer = () => {
    if (networkPrinter?.ip_address) {
      handleNetworkPrint(false);
      return;
    }
    const el = document.getElementById('final-bill-customer-print');
    if (el) printHtml(el.innerHTML, `Customer Bill #${billNumber}`, printZoomScale);
  };

  const handlePrintVendor = () => {
    if (networkPrinter?.ip_address) {
      handleNetworkPrint(true);
      return;
    }
    const el = document.getElementById('final-bill-vendor-print');
    if (el) printHtml(el.innerHTML, `Vendor Tag #${billNumber}`, printZoomScale);
  };

  const handleBluetoothPrint = async (forVendor: boolean) => {
    setBtStatus('Searching for Bluetooth printer...');
    const res = await printDirectBluetooth(getEscPosData(forVendor));

    if (res.success) {
      setBtStatus('✓ Printed directly via Bluetooth without watermark!');
      setTimeout(() => setBtStatus(null), 4000);
    } else {
      setBtStatus(`Notice: ${res.message}`);
      setTimeout(() => setBtStatus(null), 6000);
    }
  };

  const handleRawBtPrint = (forVendor: boolean) => {
    const res = printDirectRawBT(getEscPosData(forVendor), cutterFeedMm);
    if (res.success) {
      setBtStatus('✓ Opened RawBT with 100% native 80mm ESC/POS stream!');
      setTimeout(() => setBtStatus(null), 4000);
    } else {
      setBtStatus(`RawBT notice: ${res.message}`);
      setTimeout(() => setBtStatus(null), 5000);
    }
  };

  const handleRawBtPrintBoth = () => {
    const res = printDirectRawBTBoth(getEscPosData(false), getEscPosData(true), cutterFeedMm);
    if (res.success) {
      setBtStatus('✓ Opened RawBT with both slips in 100% native 80mm ESC/POS stream!');
      setTimeout(() => setBtStatus(null), 4000);
    } else {
      setBtStatus(`RawBT notice: ${res.message}`);
      setTimeout(() => setBtStatus(null), 5000);
    }
  };

  // 1. CUSTOMER BILL (80mm Full-Width Edge-to-Edge Spread & High Clarity)
  const renderCustomerBill = () => {
    return (
      <div
        className="receipt-content-wrapper thermal-full-width"
        style={{
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
          backgroundColor: '#ffffff',
          color: '#000000',
          fontFamily: 'Arial, Helvetica, sans-serif',
          padding: '2px 4px',
          margin: '0 auto'
        }}
      >
        {/* Brand Header (Telephone removed next to WashHub) */}
        <div style={{ textAlign: 'center', paddingBottom: '6px', borderBottom: '3.5px solid #000000' }}>
          <h1 style={{ margin: 0, fontSize: '34px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '1px', lineHeight: 1.1 }}>
            {(payload.shopName?.replace(/wash\s*bay/gi, 'WashHub') || 'WashHub').toUpperCase()}
          </h1>
          <div style={{ fontSize: '15px', fontWeight: 'bold', fontStyle: 'italic', marginTop: '4px', color: '#111827' }}>
            We do your laundry right - all day every day
          </div>
          <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#1f2937', marginTop: '3px' }}>
            101/C, Galle Road, Mount Lavinia
          </div>
        </div>

        {/* Bill Number & Badge Header - Full 100% Width */}
        <table style={{ width: '100%', borderCollapse: 'collapse', borderBottom: '3px solid #000000', margin: '5px 0', padding: '3px 0' }}>
          <tbody>
            <tr>
              <td style={{ textAlign: 'left', verticalAlign: 'middle', width: '50%' }}>
                <span style={{ backgroundColor: '#000000', color: '#ffffff', padding: '5px 10px', fontSize: '15px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.5px', display: 'inline-block' }}>
                  FINAL CUSTOMER BILL
                </span>
              </td>
              <td style={{ textAlign: 'right', verticalAlign: 'middle', width: '50%' }}>
                <span style={{ fontSize: '16px', fontWeight: 900, textTransform: 'uppercase', marginRight: '4px' }}>Bill #</span>
                <span style={{ fontSize: '34px', fontWeight: 900, letterSpacing: '1px' }}>{billNumber}</span>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Customer & Order Metadata Section - Spread Across Full Width */}
        <table style={{ width: '100%', borderCollapse: 'collapse', borderBottom: '2.5px solid #000000', marginBottom: '5px', paddingBottom: '4px', fontSize: '15px' }}>
          <tbody>
            <tr>
              <td style={{ width: '38%', fontWeight: 900, color: '#111827', padding: '3px 0' }}>Customer Name</td>
              <td style={{ width: '4%', fontWeight: 900 }}>:</td>
              <td style={{ width: '58%', fontWeight: 900, textTransform: 'uppercase', fontSize: '17px', padding: '3px 0' }}>{payload.customer}</td>
            </tr>
            <tr>
              <td style={{ width: '38%', fontWeight: 900, color: '#111827', padding: '3px 0' }}>Contact #</td>
              <td style={{ width: '4%', fontWeight: 900 }}>:</td>
              <td style={{ width: '58%', fontWeight: 900, fontSize: '16px', padding: '3px 0' }}>{payload.mobile}</td>
            </tr>
            <tr>
              <td style={{ width: '38%', fontWeight: 'bold', color: '#1f2937', padding: '3px 0' }}>Date</td>
              <td style={{ width: '4%', fontWeight: 'bold' }}>:</td>
              <td style={{ width: '58%', fontWeight: 'bold', fontSize: '14px', padding: '3px 0' }}>{formattedDate} {formattedTime}</td>
            </tr>
            <tr>
              <td style={{ width: '38%', fontWeight: 900, color: '#111827', padding: '3px 0' }}>Weight</td>
              <td style={{ width: '4%', fontWeight: 900 }}>:</td>
              <td style={{ width: '58%', fontWeight: 900, fontSize: '17px', padding: '3px 0' }}>
                Kg {payload.weight} {payload.pieces ? <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#374151' }}>({payload.pieces} pcs)</span> : ''}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Middle Section: Status / Delivery Box (Left) & Services Table (Right) */}
        <table style={{ width: '100%', borderCollapse: 'collapse', borderBottom: '2.5px solid #000000', marginBottom: '5px' }}>
          <tbody>
            <tr>
              {/* Left Column */}
              <td style={{ width: '48%', verticalAlign: 'top', paddingRight: '5px' }}>
                <div style={{ fontSize: '13px', fontWeight: 900, textTransform: 'uppercase', color: '#111827', marginBottom: '3px' }}>
                  STATUS
                </div>
                <div style={{ border: '2.5px solid #000000', borderRadius: '3px', overflow: 'hidden', textAlign: 'center' }}>
                  <div style={{ backgroundColor: '#000000', color: '#ffffff', fontSize: '12px', fontWeight: 900, padding: '3px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    Pickup / Settlement
                  </div>
                  <div style={{ padding: '6px 3px', fontSize: '16px', fontWeight: 900, backgroundColor: '#f9fafb', color: balanceDue <= 0 ? '#065f46' : '#b91c1c' }}>
                    {balanceDue <= 0 ? '✓ Fully Paid' : `Bal: Rs. ${balanceDue.toFixed(2)}`}
                  </div>
                </div>

                <div style={{ marginTop: '8px', fontSize: '14px', fontWeight: 900 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span>
                      Fold <span style={{ display: 'inline-block', border: '2px solid #000000', width: '18px', height: '18px', textAlign: 'center', lineHeight: '16px', fontWeight: 900, fontSize: '14px' }}>{isFold ? '✓' : ''}</span>
                    </span>
                    <span>
                      Hanger <span style={{ display: 'inline-block', border: '2px solid #000000', width: '18px', height: '18px', textAlign: 'center', lineHeight: '16px', fontWeight: 900, fontSize: '14px' }}>{isHanger ? '✓' : ''}</span>
                    </span>
                  </div>
                  <div style={{ marginTop: '5px', fontSize: '12px', color: '#1f2937', fontWeight: 'bold' }}>
                    Hanger Rec <span style={{ display: 'inline-block', border: '1.5px solid #000000', width: '18px', height: '18px', textAlign: 'center', lineHeight: '16px', fontWeight: 900, fontSize: '12px' }}>{hangerQty > 0 ? hangerQty : ''}</span>
                  </div>
                </div>
              </td>

              {/* Right Column: Services */}
              <td style={{ width: '52%', verticalAlign: 'top', paddingLeft: '5px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <tbody>
                    {/* Wash & Dry Row */}
                    {hasWashDry && (
                      <tr>
                        <td style={{ fontSize: '14px', fontWeight: 900, padding: '3px 0' }}>
                          Wash &amp; Dry <span style={{ display: 'inline-block', border: '2px solid #000000', width: '18px', height: '18px', textAlign: 'center', lineHeight: '15px', fontWeight: 900, fontSize: '14px' }}>✓</span>
                        </td>
                        <td style={{ textAlign: 'right', padding: '3px 0' }}>
                          <span style={{ fontSize: '12px', fontWeight: 900, marginRight: '3px' }}>Rs.</span>
                          <span style={{ display: 'inline-block', border: '2px solid #000000', minWidth: '78px', padding: '3px 5px', textAlign: 'right', fontWeight: 900, fontSize: '15px', backgroundColor: '#f9fafb' }}>
                            {supBilling?.wash_dry_amount ? supBilling.wash_dry_amount.toFixed(2) : payload.final_amount.toFixed(2)}
                          </span>
                        </td>
                      </tr>
                    )}

                    {/* Wash Row */}
                    {hasWash && (
                      <tr>
                        <td style={{ fontSize: '14px', fontWeight: 900, padding: '3px 0' }}>
                          Wash <span style={{ display: 'inline-block', border: '2px solid #000000', width: '18px', height: '18px', textAlign: 'center', lineHeight: '15px', fontWeight: 900, fontSize: '14px' }}>✓</span>
                        </td>
                        <td style={{ textAlign: 'right', padding: '3px 0' }}>
                          <span style={{ fontSize: '12px', fontWeight: 900, marginRight: '3px' }}>Rs.</span>
                          <span style={{ display: 'inline-block', border: '2px solid #000000', minWidth: '78px', padding: '3px 5px', textAlign: 'right', fontWeight: 900, fontSize: '15px', backgroundColor: '#f9fafb' }}>
                            {supBilling?.wash_amount ? supBilling.wash_amount.toFixed(2) : payload.final_amount.toFixed(2)}
                          </span>
                        </td>
                      </tr>
                    )}

                    {/* Dry Row */}
                    {hasDry && (
                      <tr>
                        <td style={{ fontSize: '14px', fontWeight: 900, padding: '3px 0' }}>
                          Dry <span style={{ display: 'inline-block', border: '2px solid #000000', width: '18px', height: '18px', textAlign: 'center', lineHeight: '15px', fontWeight: 900, fontSize: '14px' }}>✓</span>
                        </td>
                        <td style={{ textAlign: 'right', padding: '3px 0' }}>
                          <span style={{ fontSize: '12px', fontWeight: 900, marginRight: '3px' }}>Rs.</span>
                          <span style={{ display: 'inline-block', border: '2px solid #000000', minWidth: '78px', padding: '3px 5px', textAlign: 'right', fontWeight: 900, fontSize: '15px', backgroundColor: '#f9fafb' }}>
                            {supBilling?.dry_amount > 0 ? supBilling.dry_amount.toFixed(2) : 'Inc.'}
                          </span>
                        </td>
                      </tr>
                    )}

                    {/* Iron Row */}
                    {hasIron && (
                      <tr>
                        <td style={{ fontSize: '14px', fontWeight: 900, padding: '3px 0' }}>
                          Iron <span style={{ display: 'inline-block', border: '2px solid #000000', width: '18px', height: '18px', textAlign: 'center', lineHeight: '15px', fontWeight: 900, fontSize: '14px' }}>✓</span>
                        </td>
                        <td style={{ textAlign: 'right', padding: '3px 0' }}>
                          <span style={{ fontSize: '12px', fontWeight: 900, marginRight: '3px' }}>Rs.</span>
                          <span style={{ display: 'inline-block', border: '2px solid #000000', minWidth: '78px', padding: '3px 5px', textAlign: 'right', fontWeight: 900, fontSize: '15px', backgroundColor: '#f9fafb' }}>
                            {supBilling?.iron_amount > 0 ? supBilling.iron_amount.toFixed(2) : 'Inc.'}
                          </span>
                        </td>
                      </tr>
                    )}

                    {/* D/C Row */}
                    {hasDC && (
                      <tr>
                        <td style={{ fontSize: '14px', fontWeight: 900, padding: '3px 0' }}>
                          D/C <span style={{ display: 'inline-block', border: '2px solid #000000', width: '18px', height: '18px', textAlign: 'center', lineHeight: '15px', fontWeight: 900, fontSize: '14px' }}>✓</span>
                        </td>
                        <td style={{ textAlign: 'right', padding: '3px 0' }}>
                          <span style={{ fontSize: '12px', fontWeight: 900, marginRight: '3px' }}>Rs.</span>
                          <span style={{ display: 'inline-block', border: '2px solid #000000', minWidth: '78px', padding: '3px 5px', textAlign: 'right', fontWeight: 900, fontSize: '15px', backgroundColor: '#f9fafb' }}>
                            {supBilling?.dc_amount > 0 ? supBilling.dc_amount.toFixed(2) : 'Inc.'}
                          </span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Financial Section: Formatted with full-width outline boxes */}
        <table style={{ width: '100%', borderCollapse: 'collapse', margin: '6px 0' }}>
          <tbody>
            <tr>
              <td style={{ fontSize: '16px', fontWeight: 900, textTransform: 'uppercase', padding: '4px 0' }}>
                TOTAL AMOUNT
              </td>
              <td style={{ textAlign: 'right', padding: '4px 0' }}>
                <span style={{ fontSize: '14px', fontWeight: 900, marginRight: '4px' }}>Rs.</span>
                <span style={{ display: 'inline-block', border: '2.5px solid #000000', minWidth: '110px', padding: '4px 8px', textAlign: 'right', fontWeight: 900, fontSize: '20px', backgroundColor: '#f9fafb' }}>
                  {payload.final_amount.toFixed(2)}
                </span>
              </td>
            </tr>
            <tr>
              <td style={{ fontSize: '14px', fontWeight: 900, textTransform: 'uppercase', color: '#1f2937', padding: '3px 0' }}>
                CASH RECEIVED
              </td>
              <td style={{ textAlign: 'right', padding: '3px 0' }}>
                <span style={{ fontSize: '13px', fontWeight: 'bold', marginRight: '4px' }}>Rs.</span>
                <span style={{ display: 'inline-block', border: '2px solid #000000', minWidth: '110px', padding: '3px 8px', textAlign: 'right', fontWeight: 'bold', fontSize: '16px', backgroundColor: '#f9fafb' }}>
                  {payload.received_cash.toFixed(2)}
                </span>
              </td>
            </tr>
            {changeDue > 0 && (
              <tr>
                <td style={{ fontSize: '14px', fontWeight: 900, textTransform: 'uppercase', color: '#065f46', padding: '3px 0' }}>
                  CHANGE RETURNED
                </td>
                <td style={{ textAlign: 'right', padding: '3px 0' }}>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', marginRight: '4px' }}>Rs.</span>
                  <span style={{ display: 'inline-block', border: '2px solid #000000', minWidth: '110px', padding: '3px 8px', textAlign: 'right', fontWeight: 'bold', fontSize: '16px', backgroundColor: '#ecfdf5' }}>
                    {changeDue.toFixed(2)}
                  </span>
                </td>
              </tr>
            )}
            <tr>
              <td style={{ fontSize: '16px', fontWeight: 900, textTransform: 'uppercase', padding: '4px 0' }}>
                {balanceDue > 0 ? 'BALANCE DUE' : 'BALANCE TO BE PAID'}
              </td>
              <td style={{ textAlign: 'right', padding: '4px 0' }}>
                <span style={{ fontSize: '14px', fontWeight: 900, marginRight: '4px' }}>Rs.</span>
                <span style={{ display: 'inline-block', border: '3px solid #000000', minWidth: '110px', padding: '4px 8px', textAlign: 'right', fontWeight: 900, fontSize: '20px', backgroundColor: balanceDue > 0 ? '#fef2f2' : '#f3f4f6' }}>
                  {balanceDue > 0 ? balanceDue.toFixed(2) : '0.00'}
                </span>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Divider Bar */}
        <div style={{ height: '3px', backgroundColor: '#000000', width: '100%', margin: '5px 0' }}></div>

        {/* Hours Bar */}
        <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '14px', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '4px 0' }}>
          Open 7.30 am. to 7.30 pm. 365 Days
        </div>

        {/* Footer Terms with Square Bullets (■) */}
        <div style={{ fontSize: '12px', lineHeight: 1.35, borderTop: '2px solid #000000', paddingTop: '5px', color: '#000000', fontWeight: 'bold' }}>
          <p style={{ margin: '3px 0', display: 'flex', alignItems: 'flex-start', gap: '5px' }}>
            <span style={{ fontWeight: 900 }}>■</span>
            <span>Please provide your bill at collection</span>
          </p>
          <p style={{ margin: '3px 0', display: 'flex', alignItems: 'flex-start', gap: '5px' }}>
            <span style={{ fontWeight: 900 }}>■</span>
            <span>Collect all items before 30 days from billing date</span>
          </p>
          <p style={{ margin: '3px 0', display: 'flex', alignItems: 'flex-start', gap: '5px' }}>
            <span style={{ fontWeight: 900 }}>■</span>
            <span>We are not responsible for colorfastness in clothes. Check care labels before wash/dry.</span>
          </p>
        </div>

        {/* End of slip boundary marker */}
        <div style={{ textAlign: 'center', fontFamily: 'monospace', fontSize: '11px', fontWeight: 900, color: '#000000', padding: '4px 0', borderTop: '1.5px dotted #000000', marginTop: '4px' }}>
          - - - - - END OF CUSTOMER BILL - - - - -
        </div>

        {/* Physical blank feed buffer: 48mm past cutter knife */}
        <div className="receipt-cutter-spacer" style={{ minHeight: '48mm', height: '48mm', display: 'block', clear: 'both', width: '100%', paddingTop: '4px' }} aria-hidden="true">
          <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '13px', textTransform: 'uppercase', letterSpacing: '1px', color: '#000000' }}>
            *** THANK YOU · COME AGAIN ***
          </div>
          <div style={{ height: '32mm' }}>&nbsp;</div>
          <div style={{ textAlign: 'center', fontSize: '9px', color: '#000000', fontFamily: 'monospace' }}>. &nbsp; . &nbsp; .</div>
        </div>
      </div>
    );
  };

  // 2. VENDOR WORKSHOP TAG (Full 100% Width 80mm Spread with Centered QR Code)
  const renderVendorTag = () => (
    <div
      className="receipt-content-wrapper thermal-full-width"
      style={{
        width: '100%',
        maxWidth: '100%',
        boxSizing: 'border-box',
        backgroundColor: '#ffffff',
        color: '#000000',
        fontFamily: 'Arial, Helvetica, sans-serif',
        padding: '2px 4px',
        margin: '0 auto'
      }}
    >
      {/* Outer Card replicating physical tag card across full width */}
      <div style={{ border: '3.5px solid #000000', padding: '8px', backgroundColor: '#ffffff', width: '100%', boxSizing: 'border-box' }}>
        {/* Brand Block (Telephone removed next to WashHub) */}
        <table style={{ width: '100%', borderCollapse: 'collapse', borderBottom: '3px solid #000000', paddingBottom: '5px', marginBottom: '6px' }}>
          <tbody>
            <tr>
              <td style={{ textAlign: 'left', verticalAlign: 'middle' }}>
                <h2 style={{ margin: 0, fontSize: '30px', fontWeight: 900, textTransform: 'uppercase', lineHeight: 1 }}>
                  {(payload.shopName?.replace(/wash\s*bay/gi, 'WashHub') || 'WashHub').toUpperCase()}
                </h2>
              </td>
              <td style={{ textAlign: 'right', verticalAlign: 'middle' }}>
                <span style={{ fontSize: '15px', fontWeight: 900, textTransform: 'uppercase', backgroundColor: '#000000', color: '#ffffff', padding: '5px 10px', display: 'inline-block' }}>
                  {[hasWash && 'WASH', hasDry && 'DRY', hasIron && 'IRON', hasDC && 'D/C'].filter(Boolean).join(' · ') || 'WASH · DRY'}
                </span>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Form Fields Table with clear rectangular outline boxes spreading 100% */}
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: '0 4px', fontSize: '15px' }}>
          <tbody>
            {/* Wash & Dry Row */}
            {hasWashDry && (
              <tr>
                <td style={{ width: '26%', fontWeight: 900, fontSize: '16px' }}>Wash &amp; Dry :</td>
                <td style={{ width: '74%' }}>
                  <div style={{ border: '2px solid #000000', padding: '4px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 900, backgroundColor: '#f9fafb', fontSize: '16px' }}>
                    <span>✓ Included</span>
                    <span>{supBilling?.wash_dry_amount > 0 ? `Rs. ${supBilling.wash_dry_amount.toFixed(0)}` : '[ Combo ]'}</span>
                  </div>
                </td>
              </tr>
            )}

            {/* Wash Row */}
            {hasWash && (
              <tr>
                <td style={{ width: '26%', fontWeight: 900, fontSize: '16px' }}>Wash :</td>
                <td style={{ width: '74%' }}>
                  <div style={{ border: '2px solid #000000', padding: '4px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 900, backgroundColor: '#f9fafb', fontSize: '16px' }}>
                    <span>✓ Included</span>
                    <span>[ Load ]</span>
                  </div>
                </td>
              </tr>
            )}

            {/* Dry Row */}
            <tr>
              <td style={{ width: '26%', fontWeight: 900, fontSize: '16px' }}>Dry :</td>
              <td style={{ width: '74%' }}>
                <div style={{ border: '2px solid #000000', padding: '4px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 900, backgroundColor: '#f9fafb', fontSize: '16px' }}>
                  <span>{hasDry ? '✓ Included' : '[  ]'}</span>
                  <span>[ Dryer ]</span>
                </div>
              </td>
            </tr>

            {/* Iron Row */}
            {hasIron && (
              <tr>
                <td style={{ width: '26%', fontWeight: 900, fontSize: '16px' }}>Iron :</td>
                <td style={{ width: '74%' }}>
                  <div style={{ border: '2px solid #000000', padding: '4px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 900, backgroundColor: '#f9fafb', fontSize: '16px' }}>
                    <span>✓ Included</span>
                    <span>[ Press ]</span>
                  </div>
                </td>
              </tr>
            )}

            {/* D/C Row */}
            {hasDC && (
              <tr>
                <td style={{ width: '26%', fontWeight: 900, fontSize: '16px' }}>D/C :</td>
                <td style={{ width: '74%' }}>
                  <div style={{ border: '2px solid #000000', padding: '4px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 900, backgroundColor: '#f9fafb', fontSize: '16px' }}>
                    <span>✓ Included</span>
                    <span>[ Dry Clean ]</span>
                  </div>
                </td>
              </tr>
            )}

            {/* Amount Row */}
            <tr>
              <td style={{ width: '26%', fontWeight: 900, fontSize: '16px' }}>Amount :</td>
              <td style={{ width: '74%' }}>
                <div style={{ border: '2.5px solid #000000', padding: '4px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 900, backgroundColor: '#f9fafb', fontSize: '18px' }}>
                  <span>Rs. {payload.final_amount.toFixed(2)}</span>
                  {balanceDue > 0 && <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#b91c1c' }}>(Due: Rs. {balanceDue.toFixed(2)})</span>}
                </div>
              </td>
            </tr>

            {/* In Date Row */}
            <tr>
              <td style={{ width: '26%', fontWeight: 900, fontSize: '16px' }}>In date :</td>
              <td style={{ width: '74%' }}>
                <div style={{ border: '2px solid #000000', padding: '4px 8px', fontWeight: 900, backgroundColor: '#f9fafb', fontSize: '15px' }}>
                  {formattedDate} {formattedTime}
                </div>
              </td>
            </tr>

            {/* Name Row */}
            <tr>
              <td style={{ width: '26%', fontWeight: 900, fontSize: '16px' }}>Name :</td>
              <td style={{ width: '74%' }}>
                <div style={{ border: '2px solid #000000', padding: '4px 8px', fontWeight: 900, textTransform: 'uppercase', backgroundColor: '#f9fafb', fontSize: '18px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {payload.customer}
                </div>
              </td>
            </tr>

            {/* Weight Row */}
            <tr>
              <td style={{ width: '26%', fontWeight: 900, fontSize: '16px' }}>Weight :</td>
              <td style={{ width: '74%' }}>
                <div style={{ border: '2px solid #000000', padding: '4px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 900, backgroundColor: '#f9fafb', fontSize: '17px' }}>
                  <span>{payload.weight}</span>
                  {payload.pieces && <span style={{ fontSize: '13px', color: '#111827' }}>({payload.pieces} pcs)</span>}
                </div>
              </td>
            </tr>

            {/* Bill # Row - Extra Prominent */}
            <tr>
              <td style={{ width: '26%', fontWeight: 900, fontSize: '17px', paddingTop: '6px' }}>Bill # :</td>
              <td style={{ width: '74%', paddingTop: '6px' }}>
                <div style={{ border: '3px solid #000000', padding: '6px 8px', textAlign: 'center', fontWeight: 900, fontSize: '36px', letterSpacing: '4px', backgroundColor: '#f3f4f6' }}>
                  {billNumber}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* QR Code Section (Centered and Large) */}
      <div style={{ textAlign: 'center', paddingTop: '8px', paddingBottom: '8px', borderTop: '2px dashed #000000', marginTop: '6px' }}>
        <div style={{ fontSize: '15px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: '5px' }}>
          SCAN WHEN READY
        </div>
        <div style={{ display: 'inline-block', padding: '5px', backgroundColor: '#ffffff', border: '3px solid #000000' }}>
          <QRCodeSVG value={typeof window !== 'undefined' ? `${window.location.origin}/scan/${encodeURIComponent(billNumber)}` : billNumber} size={180} level="M" />
        </div>
        <div style={{ fontFamily: 'monospace', fontWeight: 900, fontSize: '20px', marginTop: '5px', letterSpacing: '1.5px' }}>
          {billNumber}
        </div>
        <div style={{ fontSize: '12px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '1px', color: '#000000', marginTop: '3px' }}>
          VENDOR COPY · ATTACH TO LAUNDRY SACK
        </div>
      </div>

      {/* End of slip boundary marker */}
      <div style={{ textAlign: 'center', fontFamily: 'monospace', fontSize: '10px', color: '#1f2937', padding: '3px 0', borderTop: '1px dotted #000000', marginTop: '3px' }}>
        - - - - - END OF VENDOR TAG - - - - -
      </div>

      {/* Physical blank feed buffer: 48mm past cutter knife */}
      <div className="receipt-cutter-spacer" style={{ minHeight: '48mm', height: '48mm', display: 'block', clear: 'both', width: '100%', paddingTop: '4px' }} aria-hidden="true">
        <div style={{ textAlign: 'center', fontWeight: 'bold', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px', color: '#000000' }}>
          *** VENDOR SACK COPY ***
        </div>
        <div style={{ height: '32mm' }}>&nbsp;</div>
        <div style={{ textAlign: 'center', fontSize: '8px', color: '#000000', fontFamily: 'monospace' }}>. &nbsp; . &nbsp; .</div>
      </div>
    </div>
  );

  return (
    <div className={`bg-white w-full h-full flex flex-col min-h-0 overflow-hidden mx-auto ${inline ? "rounded-none shadow-none" : "rounded-2xl shadow-2xl"}`}>
      
      {/* Header Bar */}
      <div className="p-2.5 sm:p-3 bg-slate-900 text-white flex justify-between items-center shrink-0">
        <div className="flex items-center gap-2">
          <FileText className="w-5 h-5 text-emerald-400" />
          <h3 className="font-bold text-sm sm:text-base">Final Checkout Bill</h3>
          <span className="text-[11px] bg-slate-800 text-emerald-300 px-2 py-0.5 rounded font-mono border border-slate-700">
            80mm / 3-inch Roll
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {/* Network Printer Status Button */}
          <button
            onClick={() => setShowNetworkModal(true)}
            title={networkPrinter ? `Network printer: ${networkPrinter.ip_address}:${networkPrinter.port || 9100}` : 'Configure Network Printer (IP/Port)'}
            className={`flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-lg border transition ${
              networkPrinter?.ip_address
                ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300 hover:bg-emerald-900'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-750'
            }`}
          >
            <Wifi className="h-3.5 w-3.5" />
            <span className="hidden sm:inline font-mono">
              {networkPrinter?.ip_address ? networkPrinter.ip_address : 'Network Printer'}
            </span>
          </button>

          <button onClick={onClose} className="p-1.5 hover:bg-slate-800 rounded transition-colors text-slate-300 cursor-pointer">
            <Check className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Preview Tab Selector */}
      <div className="bg-slate-100 p-1.5 sm:p-2 border-b border-slate-200 flex justify-center gap-2 shrink-0">
        <button
          onClick={() => setActivePreviewTab('customer')}
          className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
            activePreviewTab === 'customer'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
          }`}
        >
          <ReceiptText className="w-3.5 h-3.5" />
          <span>Customer Bill</span>
        </button>
        <button
          onClick={() => setActivePreviewTab('vendor')}
          className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
            activePreviewTab === 'vendor'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
          }`}
        >
          <Tag className="w-3.5 h-3.5" />
          <span>Vendor Tag ({hasIron ? 'Wash Dry Iron' : 'Wash Dry'})</span>
        </button>
      </div>

      {/* Bluetooth Status Toast */}
      {btStatus && (
        <div className="bg-blue-50 border-b border-blue-200 px-3 py-1.5 text-xs text-blue-900 font-medium flex items-center justify-between shrink-0">
          <span>{btStatus}</span>
          <button onClick={() => setBtStatus(null)} className="text-blue-500 font-bold ml-2">✕</button>
        </div>
      )}

      {/* Interactive Preview Canvas - Flexibly Scrollable */}
      <div className="p-2 sm:p-4 bg-slate-200 flex justify-center flex-1 min-h-0 overflow-y-auto items-start">
        <div className="w-full max-w-[340px] shadow-2xl rounded-sm overflow-hidden bg-white my-auto sm:my-0">
          {activePreviewTab === 'customer' ? renderCustomerBill() : renderVendorTag()}
        </div>

        {/* Hidden Printable Nodes */}
        <div id="final-bill-customer-print" className="hidden">
          <div className="receipt-page receipt-page-last" style={{ width: '100%', margin: '0', pageBreakAfter: 'auto', breakAfter: 'auto' }}>
            {renderCustomerBill()}
          </div>
        </div>

        <div id="final-bill-vendor-print" className="hidden">
          <div className="receipt-page receipt-page-last" style={{ width: '100%', margin: '0', pageBreakAfter: 'auto', breakAfter: 'auto' }}>
            {renderVendorTag()}
          </div>
        </div>

        <div id="final-bill-both-print" className="hidden">
          <div className="receipt-page" style={{ width: '100%', margin: '0', pageBreakAfter: 'always', breakAfter: 'page' }}>
            {renderCustomerBill()}
          </div>
          <div className="receipt-page receipt-page-last" style={{ width: '100%', margin: '0', pageBreakAfter: 'auto', breakAfter: 'auto' }}>
            {renderVendorTag()}
          </div>
        </div>
      </div>
      
      {/* Footer Controls - Compact, Pinned, Never Cut Off */}
      <div className="p-2 sm:p-2.5 bg-white border-t border-slate-200 flex flex-col gap-1.5 shrink-0 z-10 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
        {/* Paper Spread Selector (Ensures 100% full paper roll coverage) */}
        <div className="flex items-center justify-between text-[11px] px-1 py-0.5 text-slate-700 font-bold bg-slate-50 border border-slate-200 rounded-lg">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800">80mm Paper Width:</span>
          <div className="flex items-center gap-1">
            {[
              { label: 'Normal', val: 1.0 },
              { label: 'Wide (Spread)', val: 1.15 },
              { label: 'Max Width', val: 1.30 }
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => setPrintZoomScale(opt.val)}
                className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer transition ${
                  printZoomScale === opt.val
                    ? 'bg-slate-900 text-cyan-300 shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Primary Action Button - 100% Showcase Visibility */}
        <div className="w-full flex flex-col gap-1.5">
          <button
            onClick={handlePrintBoth}
            title="Prints both Customer Slip and Vendor Tag copies on 80mm roll"
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 min-h-[46px] text-sm sm:text-base font-black tracking-wide text-white bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 hover:from-emerald-500 hover:to-teal-500 active:scale-[0.99] rounded-xl shadow-md shadow-emerald-600/30 ring-2 ring-emerald-400/50 hover:ring-emerald-300 transition-all cursor-pointer"
          >
            <Printer className="h-5 w-5 shrink-0 text-white" />
            <div className="flex flex-col items-center sm:items-start text-left leading-tight">
              <span className="font-black uppercase tracking-wider">PRINT BOTH COPIES (80MM)</span>
              <span className="text-[10px] text-emerald-100 font-medium">Customer Bill + Sack Vendor Tag</span>
            </div>
          </button>
          
          <div className="flex items-center gap-2">
            <button
              onClick={handleRawBtPrintBoth}
              title="Direct RawBT Print (Both Slips)"
              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 text-xs sm:text-sm font-extrabold text-amber-950 bg-amber-300 hover:bg-amber-400 border border-amber-500 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5 text-amber-900 fill-amber-700" />
              <span>RawBT Both Slips</span>
            </button>
            {isWebBluetoothSupported() && (
              <button
                onClick={() => handleBluetoothPrint(activePreviewTab === 'vendor')}
                title="Prints directly to Bluetooth printer with NO RawBT app watermark"
                className="flex items-center gap-1 px-3 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg shadow-xs hover:bg-indigo-100 transition-colors cursor-pointer"
              >
                <Bluetooth className="h-3.5 w-3.5 text-indigo-600" />
                <span>Direct BT</span>
              </button>
            )}
          </div>
        </div>

        {/* Secondary Actions Row */}
        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-200 text-xs">
          <div className="text-[10px] sm:text-[11px] text-slate-500 font-bold uppercase tracking-wider">
            Individual:
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={handlePrintCustomer}
              title="Prints Customer Copy only"
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
            >
              <Printer className="h-3 w-3 text-blue-600" />
              <span>Customer</span>
            </button>
            
            <button
              onClick={handlePrintVendor}
              title="Prints Vendor Copy with QR code only"
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-slate-700 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <Tag className="h-3 w-3 text-slate-600" />
              <span>Vendor</span>
            </button>

            <button
              onClick={onClose}
              className="px-2.5 py-1 text-xs font-bold text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {/* Network Printer Configuration Modal */}
      <NetworkPrinterModal
        isOpen={showNetworkModal}
        onClose={() => setShowNetworkModal(false)}
        onPrinterConfigured={(cfg) => setNetworkPrinter(cfg)}
      />

    </div>
  );
}
