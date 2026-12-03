import { useState } from 'react';
import { CreditCard, Upload, X, FileText, CheckCircle2, AlertCircle, Loader2, ShieldCheck } from 'lucide-react';
import { message } from 'antd';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useOnboardingStore } from '@/stores/onboardingStore';
import { verifyPAN } from '@/services/surepassApi';

export function PANDetailsStep() {
  const { formData, updatePANDetails, setPANVerificationStatus, supplierData, supplierId } = useOnboardingStore();
  const { panDetails, basicInfo } = formData;
  const existingPanUrl = supplierData?.custom_pan_img;
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<'success' | 'error' | null>(null);
  const [verificationMessage, setVerificationMessage] = useState<string>('');

  // Determine if business type is Company or Individual
  const isCompany = basicInfo.business_type === 'Supplier' || basicInfo.business_type === 'supplier';
  const panLabel = isCompany ? 'PAN Number (Company)' : 'PAN Number (Individual)';

  const handlePANChange = (value: string) => {
    const next = value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10);
    if (next !== panDetails.pan_number) {
      // PAN edited: invalidate previous verification
      updatePANDetails({ pan_number: next, full_name: '', dob: '' });
      setPANVerificationStatus(null);
      setVerificationStatus(null);
      setVerificationMessage('');
    }
  };

  const handleVerify = async () => {
    const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

    // Validate only PAN number before verification
    message.destroy();
    if (!panDetails.pan_number.trim()) {
      message.error({ content: 'Please enter PAN number', key: 'validation-error' });
      return;
    }

    if (!panRegex.test(panDetails.pan_number)) {
      message.error({ content: 'Please enter a valid PAN number (e.g., ABCDE1234F)', key: 'validation-error' });
      return;
    }

    setIsVerifying(true);
    setVerificationStatus(null);
    setVerificationMessage('');
    setPANVerificationStatus('pending');

    try {
      const result = await verifyPAN({
        pan_number: panDetails.pan_number,
        uhid: supplierId || '',
      });

      if (result.success && result.data?.full_name) {
        updatePANDetails({
          full_name: result.data.full_name,
          dob: result.data.dob || '',
        });

        setVerificationStatus('success');
        setVerificationMessage(result.message || 'PAN verified successfully');
        setPANVerificationStatus('success');
      } else {
        setVerificationStatus('error');
        updatePANDetails({ full_name: '', dob: '' });
        setVerificationMessage(
          result.message ||
          (result.success
            ? 'PAN is valid, but no name could be retrieved for it. Please contact purchasemanager@gericare.in.'
            : 'PAN verification failed. Please check the number and try again.')
        );
        setPANVerificationStatus('error');
      }
    } catch (error) {
      setVerificationStatus('error');
      const msg = error instanceof Error ? error.message : '';
      if (msg.includes('Too many')) {
        setVerificationMessage(msg);
      } else if (msg.includes('temporarily unavailable')) {
        setVerificationMessage(msg);
      } else {
        setVerificationMessage('PAN verification failed. Please try again.');
      }
      setPANVerificationStatus('error');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">PAN Details</h1>
        <p className="text-muted-foreground">
          Enter your Permanent Account Number (PAN) for tax verification.
        </p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col gap-6">
            {/* PAN Number */}
            <div className="flex flex-col gap-2">
              <Label htmlFor="pan_number">
                {panLabel} <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Input
                  id="pan_number"
                  placeholder="ABCDE1234F"
                  value={panDetails.pan_number}
                  onChange={(e) => handlePANChange(e.target.value)}
                  maxLength={10}
                  className="pr-12 h-14 uppercase"
                />
                <CreditCard className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
              </div>
              <p className="text-sm text-muted-foreground">
                Format: 5 letters, 4 digits, 1 letter (e.g., ABCDE1234F)
              </p>
            </div>

            {/* Verify Button */}
            <div className="flex justify-end">
              <Button 
                onClick={handleVerify} 
                disabled={isVerifying}
                className="gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                {isVerifying ? 'Verifying...' : 'Verify PAN'}
              </Button>
            </div>

            {/* Display Name and DOB (Read-only after verification) */}
            {panDetails.full_name && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="pan_full_name_display">
                  Full Name (from PAN)
                </Label>
                <Input
                  id="pan_full_name_display"
                  value={panDetails.full_name}
                  readOnly
                  className="h-14 bg-slate-50 dark:bg-slate-900"
                />
              </div>
            )}

            {panDetails.dob && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="pan_dob_display">
                  Date of Birth (from PAN)
                </Label>
                <Input
                  id="pan_dob_display"
                  type="date"
                  value={panDetails.dob}
                  readOnly
                  className="h-14 bg-slate-50 dark:bg-slate-900"
                />
              </div>
            )}

            {/* PAN Verification Status */}
            {(isVerifying || verificationStatus) && (
              <div className="flex flex-col gap-3">
                {isVerifying && (
                  <div className="flex items-center gap-2 p-3 rounded-lg bg-blue-50 text-blue-800 border border-blue-200">
                    <Loader2 className="w-5 h-5 flex-shrink-0 animate-spin" />
                    <span className="text-sm font-medium">Verifying PAN...</span>
                  </div>
                )}

                {verificationStatus && !isVerifying && (
                  <>
                    <div
                      className={`flex items-center gap-2 p-3 rounded-lg overflow-hidden ${
                        verificationStatus === 'success'
                          ? 'bg-green-50 text-green-800 border border-green-200'
                          : 'bg-red-50 text-red-800 border border-red-200'
                      }`}
                    >
                      {verificationStatus === 'success' ? (
                        <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
                      ) : (
                        <AlertCircle className="w-5 h-5 flex-shrink-0" />
                      )}
                      <span className="text-sm font-medium break-words overflow-hidden">{verificationMessage}</span>
                    </div>

                  </>
                )}
              </div>
            )}

            {/* PAN Document Upload */}
            <div className="flex flex-col gap-2">
              <Label htmlFor="pan_document">
                Upload PAN Document <span className="text-destructive">*</span>
              </Label>
              <div className="flex flex-col gap-3">
                {/* Show existing attachment from ERPNext */}
                {existingPanUrl && !panDetails.pan_document && (
                  <div className="flex items-center justify-between p-4 border rounded-lg bg-green-50 dark:bg-green-900/20 border-green-200">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="w-5 h-5 text-green-600" />
                      <span className="text-sm font-medium text-green-800 dark:text-green-400">Previously uploaded</span>
                      <a
                        href={`${import.meta.env.VITE_ERPNEXT_API_URL}${existingPanUrl}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-blue-600 underline hover:text-blue-800"
                      >
                        View file
                      </a>
                    </div>
                  </div>
                )}
                {panDetails.pan_document ? (
                  <div className="flex items-center justify-between p-4 border rounded-lg bg-muted/50">
                    <div className="flex items-center gap-3">
                      <FileText className="w-5 h-5 text-muted-foreground" />
                      <span className="text-sm font-medium">{panDetails.pan_document.name}</span>
                      <span className="text-xs text-muted-foreground">
                        ({(panDetails.pan_document.size / 1024).toFixed(2)} KB)
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => updatePANDetails({ pan_document: null })}
                      className="h-8 w-8 p-0"
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                ) : (
                  <div className="relative">
                    <Input
                      id="pan_document"
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          updatePANDetails({ pan_document: file });
                        }
                      }}
                      className="h-14 cursor-pointer"
                    />
                    <Upload className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {existingPanUrl ? 'Upload a new file to replace the existing one, or leave as is' : 'Upload PDF, JPG, or PNG file (Max 5MB)'}
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function validatePANDetails(data: {
  pan_number: string;
  full_name: string;
  dob: string;
  pan_document?: File | null;
}, existingPanUrl?: string, panVerificationStatus?: 'success' | 'error' | 'pending' | null): boolean {
  const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
  const dobRegex = /^\d{4}-\d{2}-\d{2}$/;

  // Destroy previous messages to show only one error at a time
  message.destroy();

  if (!data.pan_number.trim()) {
    message.error({ content: 'Please enter PAN number', key: 'validation-error' });
    return false;
  }
  if (!panRegex.test(data.pan_number)) {
    message.error({ content: 'Please enter a valid PAN number (e.g., ABCDE1234F)', key: 'validation-error' });
    return false;
  }
  if (panVerificationStatus !== 'success') {
    message.error({ content: 'Please verify your PAN', key: 'validation-error' });
    return false;
  }
  // 4th letter P = individual (DOB required); company PANs have no DOB
  const isIndividualPan = data.pan_number[3] === 'P';
  if (isIndividualPan && !data.dob) {
    message.error({ content: 'Date of birth missing from PAN verification. Please verify again.', key: 'validation-error' });
    return false;
  }
  if (data.dob && !dobRegex.test(data.dob)) {
    message.error({ content: 'Please enter date of birth in YYYY-MM-DD format (e.g., 2003-03-13)', key: 'validation-error' });
    return false;
  }
  // Accept either new file upload OR existing attachment from ERPNext
  if (!data.pan_document && !existingPanUrl) {
    message.error({ content: 'Please upload PAN document', key: 'validation-error' });
    return false;
  }
  if (data.pan_document && data.pan_document.size > 5 * 1024 * 1024) {
    message.error({ content: 'PAN document size should be less than 5MB', key: 'validation-error' });
    return false;
  }
  return true;
}
