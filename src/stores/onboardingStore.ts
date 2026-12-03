import { create } from 'zustand';
import type {
  OnboardingFormData,
  BasicInfoData,
  PANDetailsData,
  GSTInfoData,
  BankAccountData,
  MSMEStatusData,
  DrugLicenseData,
  ContactInformationData,
  CommercialDetailsData,
  SelfDeclarationData,
  SupplierApiData,
} from '@/types/onboarding';
import { INITIAL_FORM_DATA } from '@/types/onboarding';
import { getSupplierDataByUhid, uploadOnboardingFile, submitOnboardingViaApp, checkOnboardingStatus } from '@/services/erpnextApi';
import type { OnboardingStatus } from '@/services/erpnextApi';
import { encryptData, decryptData } from '@/utils/crypto';

// LocalStorage key for caching
const STORAGE_KEY = 'vendor-onboarding-cache';

// Helper to convert File to base64 string
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Helper to convert base64 string back to File
function base64ToFile(base64: string, fileName: string, mimeType: string): File {
  const arr = base64.split(',');
  const mime = arr[0].match(/:(.*?);/)?.[1] || mimeType;
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], fileName, { type: mime });
}

// Helper to serialize form data (converting File objects to base64)
async function serializeFormData(formData: OnboardingFormData): Promise<Partial<OnboardingFormData> & {
  _fileData?: {
    pan_document?: { base64: string; name: string; type: string };
    gst_document?: { base64: string; name: string; type: string };
    drug_license_document?: { base64: string; name: string; type: string };
    msme_document?: { base64: string; name: string; type: string };
    self_declaration_document?: { base64: string; name: string; type: string };
    authorized_distributors?: Array<{ manufacturer_name: string; document?: { base64: string; name: string; type: string } }>;
  };
}> {
  const fileData: {
    pan_document?: { base64: string; name: string; type: string };
    gst_document?: { base64: string; name: string; type: string };
    drug_license_document?: { base64: string; name: string; type: string };
    msme_document?: { base64: string; name: string; type: string };
    self_declaration_document?: { base64: string; name: string; type: string };
    authorized_distributors?: Array<{ manufacturer_name: string; document?: { base64: string; name: string; type: string } }>;
  } = {};

  if (formData.panDetails.pan_document) {
    try {
      fileData.pan_document = {
        base64: await fileToBase64(formData.panDetails.pan_document),
        name: formData.panDetails.pan_document.name,
        type: formData.panDetails.pan_document.type,
      };
    } catch (error) {
      console.warn('Failed to serialize PAN document:', error);
    }
  }

  if (formData.gstInfo.gst_document) {
    try {
      fileData.gst_document = {
        base64: await fileToBase64(formData.gstInfo.gst_document),
        name: formData.gstInfo.gst_document.name,
        type: formData.gstInfo.gst_document.type,
      };
    } catch (error) {
      console.warn('Failed to serialize GST document:', error);
    }
  }

  if (formData.drugLicense.drug_license_document) {
    try {
      fileData.drug_license_document = {
        base64: await fileToBase64(formData.drugLicense.drug_license_document),
        name: formData.drugLicense.drug_license_document.name,
        type: formData.drugLicense.drug_license_document.type,
      };
    } catch (error) {
      console.warn('Failed to serialize drug license document:', error);
    }
  }

  if (formData.msmeStatus.msme_document) {
    try {
      fileData.msme_document = {
        base64: await fileToBase64(formData.msmeStatus.msme_document),
        name: formData.msmeStatus.msme_document.name,
        type: formData.msmeStatus.msme_document.type,
      };
    } catch (error) {
      console.warn('Failed to serialize MSME document:', error);
    }
  }

  if (formData.selfDeclaration.self_declaration_document) {
    try {
      fileData.self_declaration_document = {
        base64: await fileToBase64(formData.selfDeclaration.self_declaration_document),
        name: formData.selfDeclaration.self_declaration_document.name,
        type: formData.selfDeclaration.self_declaration_document.type,
      };
    } catch (error) {
      console.warn('Failed to serialize self declaration document:', error);
    }
  }

  if (formData.commercialDetails.authorized_distributors) {
    fileData.authorized_distributors = await Promise.all(
      formData.commercialDetails.authorized_distributors.map(async (item) => {
        if (item.document) {
          try {
            return {
              manufacturer_name: item.manufacturer_name,
              document: {
                base64: await fileToBase64(item.document),
                name: item.document.name,
                type: item.document.type,
              },
            };
          } catch (error) {
            console.warn(`Failed to serialize authorized distributor document for ${item.manufacturer_name}:`, error);
            return { manufacturer_name: item.manufacturer_name };
          }
        }
        return { manufacturer_name: item.manufacturer_name };
      })
    );
  }

  return {
    ...formData,
    panDetails: {
      ...formData.panDetails,
      pan_document: null, // File removed, stored in _fileData
    },
    gstInfo: {
      ...formData.gstInfo,
      gst_document: null, // File removed, stored in _fileData
    },
    drugLicense: {
      ...formData.drugLicense,
      drug_license_document: null, // File removed, stored in _fileData
    },
    msmeStatus: {
      ...formData.msmeStatus,
      msme_document: null, // File removed, stored in _fileData
    },
    commercialDetails: {
      ...formData.commercialDetails,
      authorized_distributors: formData.commercialDetails.authorized_distributors?.map(item => ({
        manufacturer_name: item.manufacturer_name,
        document: null, // File removed, stored in _fileData
      })),
    },
    selfDeclaration: {
      ...formData.selfDeclaration,
      self_declaration_document: null, // File removed, stored in _fileData
    },
    _fileData: fileData,
  };
}

// Helper to migrate old cached data format to new format
function migrateCachedData(data: Partial<OnboardingFormData> | null): Partial<OnboardingFormData> | null {
  if (!data) return data;
  
  // Migrate invoice_discount_type from old format to new format
  if (data.commercialDetails?.invoice_discount_type) {
    const oldValue = data.commercialDetails.invoice_discount_type as string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const commercialDetails = data.commercialDetails as any;
    if (oldValue === 'on_invoice') {
      commercialDetails.invoice_discount_type = 'On Invoice';
    } else if (oldValue === 'off_invoice') {
      commercialDetails.invoice_discount_type = 'Off Invoice';
    }
  }
  
  // Migrate discount_basis from old format to new format (if needed)
  if (data.commercialDetails?.discount_basis) {
    const oldValue = data.commercialDetails.discount_basis as string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const commercialDetails = data.commercialDetails as any;
    if (oldValue === 'pts') {
      commercialDetails.discount_basis = 'PTS';
    } else if (oldValue === 'ptr') {
      commercialDetails.discount_basis = 'PTR';
    } else if (oldValue === 'mrp') {
      commercialDetails.discount_basis = 'MRP';
    }
  }
  
  // Migrate is_authorized_distributor from old format to new format
  if (data.commercialDetails?.is_authorized_distributor) {
    const oldValue = data.commercialDetails.is_authorized_distributor as string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const commercialDetails = data.commercialDetails as any;
    if (oldValue === 'yes') {
      commercialDetails.is_authorized_distributor = 'Yes';
    } else if (oldValue === 'no') {
      commercialDetails.is_authorized_distributor = 'No';
    }
  }
  
  // Migrate return_damage_type from old format to new format
  if (data.commercialDetails?.return_damage_type) {
    const oldValue = data.commercialDetails.return_damage_type as string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const commercialDetails = data.commercialDetails as any;
    if (oldValue === 'replacement') {
      commercialDetails.return_damage_type = 'Replacement';
    } else if (oldValue === '100_cn') {
      commercialDetails.return_damage_type = '100% CN';
    }
  }
  
  return data;
}

// Helper to load from localStorage and restore File objects
async function loadFromCache(supplierId: string | null): Promise<Partial<OnboardingFormData> | null> {
  if (!supplierId) return null;

  try {
    const encrypted = localStorage.getItem(`${STORAGE_KEY}-${supplierId}`);
    if (encrypted) {
      let cached: string;
      try {
        cached = await decryptData(encrypted);
      } catch {
        // Fallback: try reading as unencrypted (old format) and re-encrypt
        try {
          JSON.parse(encrypted);
          cached = encrypted;
        } catch {
          localStorage.removeItem(`${STORAGE_KEY}-${supplierId}`);
          return null;
        }
      }
      const parsed = JSON.parse(cached);
      const fileData = parsed._fileData;
      
      // Restore File objects from base64
      if (fileData) {
        if (fileData.pan_document) {
          parsed.panDetails = parsed.panDetails || {};
          parsed.panDetails.pan_document = base64ToFile(
            fileData.pan_document.base64,
            fileData.pan_document.name,
            fileData.pan_document.type
          );
        }
        
        if (fileData.gst_document) {
          parsed.gstInfo = parsed.gstInfo || {};
          parsed.gstInfo.gst_document = base64ToFile(
            fileData.gst_document.base64,
            fileData.gst_document.name,
            fileData.gst_document.type
          );
        }
        
        if (fileData.drug_license_document) {
          parsed.drugLicense = parsed.drugLicense || {};
          parsed.drugLicense.drug_license_document = base64ToFile(
            fileData.drug_license_document.base64,
            fileData.drug_license_document.name,
            fileData.drug_license_document.type
          );
        }
        
        if (fileData.msme_document) {
          parsed.msmeStatus = parsed.msmeStatus || {};
          parsed.msmeStatus.msme_document = base64ToFile(
            fileData.msme_document.base64,
            fileData.msme_document.name,
            fileData.msme_document.type
          );
        }
        
        if (fileData.self_declaration_document) {
          parsed.selfDeclaration = parsed.selfDeclaration || {};
          parsed.selfDeclaration.self_declaration_document = base64ToFile(
            fileData.self_declaration_document.base64,
            fileData.self_declaration_document.name,
            fileData.self_declaration_document.type
          );
        }

        if (fileData.authorized_distributors) {
          parsed.commercialDetails = parsed.commercialDetails || {};
          parsed.commercialDetails.authorized_distributors = fileData.authorized_distributors.map((item: { manufacturer_name: string; document?: { base64: string; name: string; type: string } }) => ({
            manufacturer_name: item.manufacturer_name,
            document: item.document ? base64ToFile(
              item.document.base64,
              item.document.name,
              item.document.type
            ) : null,
          }));
        }
      }
      
      // Remove _fileData from parsed object
      delete parsed._fileData;
      
      // Check if migration is needed
      const needsMigration = 
        parsed.commercialDetails?.invoice_discount_type === 'on_invoice' ||
        parsed.commercialDetails?.invoice_discount_type === 'off_invoice' ||
        parsed.commercialDetails?.discount_basis === 'pts' ||
        parsed.commercialDetails?.discount_basis === 'ptr' ||
        parsed.commercialDetails?.discount_basis === 'mrp' ||
        parsed.commercialDetails?.is_authorized_distributor === 'yes' ||
        parsed.commercialDetails?.is_authorized_distributor === 'no' ||
        parsed.commercialDetails?.return_damage_type === 'replacement' ||
        parsed.commercialDetails?.return_damage_type === '100_cn';
      
      // Migrate old format to new format
      const migrated = migrateCachedData(parsed);
      
      // If migration occurred, save the migrated data back to cache
      if (needsMigration && migrated) {
        // Merge with initial form data to ensure all fields are present
        const fullFormData = { ...INITIAL_FORM_DATA, ...migrated } as OnboardingFormData;
        // Note: File restoration happens in loadFromCache, so we save without files here
        saveToCache(supplierId, fullFormData);
      }
      
      return migrated;
    }
  } catch (error) {
    console.warn('Failed to load from cache:', error);
  }
  return null;
}

// Helper to save to localStorage with encryption (async, fire-and-forget)
function saveToCache(supplierId: string | null, formData: OnboardingFormData): void {
  if (!supplierId) return;

  // Fire and forget - don't block UI
  serializeFormData(formData)
    .then((serialized) => encryptData(JSON.stringify(serialized)))
    .then((encrypted) => {
      localStorage.setItem(`${STORAGE_KEY}-${supplierId}`, encrypted);
    })
    .catch((error) => {
      console.warn('Failed to save to cache:', error);
    });
}

// Helper to clear cache
function clearCache(supplierId: string | null): void {
  if (!supplierId) return;
  
  try {
    localStorage.removeItem(`${STORAGE_KEY}-${supplierId}`);
  } catch (error) {
    console.warn('Failed to clear cache:', error);
  }
}

interface OnboardingStore {
  currentStep: number;
  formData: OnboardingFormData;
  isSubmitted: boolean;
  isLoading: boolean;
  isSubmitting: boolean;
  error: string | null;
  supplierId: string | null;
  supplierName: string | null;
  supplierData: SupplierApiData | null;
  linkStatus: OnboardingStatus | 'loading' | null;
  panVerificationStatus: 'success' | 'error' | 'pending' | null;
  gstVerificationStatus: 'success' | 'error' | 'pending' | null;
  bankVerificationStatus: 'success' | 'error' | 'pending' | null;
  msmeVerificationStatus: 'success' | 'error' | 'pending' | null;
  
  // Navigation
  nextStep: () => void;
  prevStep: () => void;
  goToStep: (step: number) => void;
  
  // Data updates
  updateBasicInfo: (data: Partial<BasicInfoData>) => void;
  updatePANDetails: (data: Partial<PANDetailsData>) => void;
  updateGSTInfo: (data: Partial<GSTInfoData>) => void;
  updateBankAccount: (data: Partial<BankAccountData>) => void;
  updateMSMEStatus: (data: Partial<MSMEStatusData>) => void;
  updateDrugLicense: (data: Partial<DrugLicenseData>) => void;
  updateContactInformation: (data: Partial<ContactInformationData>) => void;
  updateCommercialDetails: (data: Partial<CommercialDetailsData>) => void;
  updateSelfDeclaration: (data: Partial<SelfDeclarationData>) => void;
  setTermsAccepted: (accepted: boolean) => void;
  setSignatureData: (data: string) => void;
  setSignaturePlace: (place: string) => void;
  setPANVerificationStatus: (status: 'success' | 'error' | 'pending' | null) => void;
  setGSTVerificationStatus: (status: 'success' | 'error' | 'pending' | null) => void;
  setBankVerificationStatus: (status: 'success' | 'error' | 'pending' | null) => void;
  setMSMEVerificationStatus: (status: 'success' | 'error' | 'pending' | null) => void;
  
  // API Actions
  initializeFromUrl: () => Promise<void>;
  submitForm: () => Promise<{ success: boolean; message: string }>;
  resetForm: () => void;
  setError: (error: string | null) => void;
}

export const useOnboardingStore = create<OnboardingStore>((set, get) => ({
  currentStep: 1,
  formData: INITIAL_FORM_DATA,
  isSubmitted: false,
  isLoading: false,
  isSubmitting: false,
  error: null,
  supplierId: null,
  supplierName: null,
  supplierData: null,
  linkStatus: null,
  panVerificationStatus: null,
  gstVerificationStatus: null,
  bankVerificationStatus: null,
  msmeVerificationStatus: null,

  nextStep: () => {
    const state = get();
    set({ currentStep: Math.min(state.currentStep + 1, 10) });
    // Save to cache after navigation
    saveToCache(state.supplierId, state.formData);
  },

  prevStep: () => {
    const state = get();
    set({ currentStep: Math.max(state.currentStep - 1, 1) });
    // Save to cache after navigation
    saveToCache(state.supplierId, state.formData);
  },

  goToStep: (step: number) => {
    const state = get();
    set({ currentStep: Math.min(Math.max(step, 1), 10) });
    // Save to cache after navigation
    saveToCache(state.supplierId, state.formData);
  },

  updateBasicInfo: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      basicInfo: { ...state.formData.basicInfo, ...data },
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  updatePANDetails: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      panDetails: { ...state.formData.panDetails, ...data },
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  updateGSTInfo: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      gstInfo: { ...state.formData.gstInfo, ...data },
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  updateBankAccount: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      bankAccount: { ...state.formData.bankAccount, ...data },
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  updateMSMEStatus: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      msmeStatus: { ...state.formData.msmeStatus, ...data },
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  updateDrugLicense: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      drugLicense: { ...state.formData.drugLicense, ...data },
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  updateContactInformation: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      contactInformation: { ...state.formData.contactInformation, ...data },
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  updateCommercialDetails: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      commercialDetails: { ...state.formData.commercialDetails, ...data },
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  updateSelfDeclaration: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      selfDeclaration: { ...state.formData.selfDeclaration, ...data },
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  setTermsAccepted: (accepted) => {
    const state = get();
    const newFormData = { ...state.formData, termsAccepted: accepted };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  setSignatureData: (data) => {
    const state = get();
    const newFormData = {
      ...state.formData,
      signatureData: data,
      signatureTimestamp: data ? new Date().toISOString() : '',
    };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  setSignaturePlace: (place) => {
    const state = get();
    const newFormData = { ...state.formData, signaturePlace: place };
    set({ formData: newFormData });
    saveToCache(state.supplierId, newFormData);
  },

  setPANVerificationStatus: (status) => set({ panVerificationStatus: status }),

  setGSTVerificationStatus: (status) => set({ gstVerificationStatus: status }),

  setBankVerificationStatus: (status) => set({ bankVerificationStatus: status }),

  setMSMEVerificationStatus: (status) => set({ msmeVerificationStatus: status }),

  setError: (error) => set({ error }),

  initializeFromUrl: async () => {
    const path = window.location.pathname.replace(/^\/+|\/+$/g, '');
    const uhid = (path && !path.includes('/')) ? path : null;

    if (!uhid) {
      set({ error: 'No supplier ID provided. Please use the link sent to your email.' });
      return;
    }

    // Skip if already initialized with same supplier (avoid double fetch)
    const currentState = get();
    if (currentState.supplierData && currentState.supplierId === uhid && !currentState.isLoading) {
      return;
    }

    set({ isLoading: true, error: null, supplierId: uhid, linkStatus: 'loading' });

    try {
      // Step 1: Check link status server-side (expiry, completed, invalid)
      const statusResult = await checkOnboardingStatus(uhid);

      if (statusResult.status !== 'valid') {
        set({ linkStatus: statusResult.status, isLoading: false });
        return;
      }

      // Step 2: Get supplier data + addresses (single call, no auth needed)
      const { supplier: supplierData, addresses } = await getSupplierDataByUhid(uhid);

      // Store resolved supplier name
      set({ supplierName: supplierData.name, linkStatus: 'valid' });

      // Extract primary and billing addresses
      const primaryAddress = addresses.find(a => a.is_primary_address === 1) || addresses[0];
      const billingAddress = addresses.find(a => a.address_type === 'Billing' && a.is_primary_address !== 1);


      // Pre-fill form with existing supplier data
      const gstStatus: 'registered' | 'not_registered' | '' =
        supplierData.gst_category === 'Registered Regular' ||
        supplierData.gst_category === 'Registered Composition'
          ? 'registered'
          : supplierData.gst_category === 'Unregistered'
            ? 'not_registered'
            : '';

      // Load cached data if available
      const cachedData = await loadFromCache(uhid);

      // Extract bank account from child table (first entry)
      const bankEntry = supplierData.custom_bank_account_details?.[0];

      // Extract MSME verification data from supplier
      const msmeVerificationData = supplierData.custom_name_of_enterprise ? {
        name_of_enterprise: supplierData.custom_name_of_enterprise || '',
        major_activity: supplierData.custom_major_activity || '',
        date_of_commencement: supplierData.custom_date_of_commencement || '',
        organization_type: supplierData.custom_organization_of_type || '',
        address: supplierData.custom_address || '',
        enterprise_type_list: (supplierData.custom_enterprise_type_list || []).map(item => ({
          classification_year: item.name_of_enterprise || '',
          enterprise_type: item.major_activity || '',
          classification_date: item.date_of_commencement || '',
        })),
      } : undefined;

      // Determine MSME status from ERPNext data
      const msmeStatus = supplierData.custom_msme_registered === 'Yes' || (supplierData.custom_msme__udyam_number || supplierData.custom_msme_registration_no)
        ? 'yes' as const
        : supplierData.custom_msme_registered === 'No'
          ? 'no' as const
          : '' as const;

      // Determine drug license status from custom_drug_license (Yes/No) or fallback to checking number
      const drugLicenseStatus = supplierData.custom_drug_license === 'Yes' || (supplierData.custom_drug_license_no || '').trim()
        ? 'yes' as const
        : supplierData.custom_drug_license === 'No'
          ? 'no' as const
          : '' as const;

      // Map escalation/contact roles
      const mapRole = (role?: string): 'hod' | 'proprietor' | 'head' | '' => {
        if (!role) return '';
        const lower = role.toLowerCase();
        if (lower === 'hod') return 'hod';
        if (lower === 'proprietor') return 'proprietor';
        if (lower === 'head') return 'head';
        return '';
      };

      // Merge: ERPNext data (base) → Cache (user edits) takes priority
      const mergedFormData: OnboardingFormData = {
        ...INITIAL_FORM_DATA,
        basicInfo: {
          ...INITIAL_FORM_DATA.basicInfo,
          company_name: cachedData?.basicInfo?.company_name || supplierData.supplier_name || '',
          email: cachedData?.basicInfo?.email || supplierData.email_id || '',
          phone: cachedData?.basicInfo?.phone || supplierData.custom_phone_no || supplierData.mobile_no || '',
          business_type: cachedData?.basicInfo?.business_type || supplierData.custom_business_type || '',
          address: cachedData?.basicInfo?.address || primaryAddress?.address_line1 || '',
          city: cachedData?.basicInfo?.city || primaryAddress?.city || '',
          state: cachedData?.basicInfo?.state || primaryAddress?.state || '',
          pincode: cachedData?.basicInfo?.pincode || primaryAddress?.pincode || '',
          billing_address_different: cachedData?.basicInfo?.billing_address_different || !!billingAddress,
          billing_address: cachedData?.basicInfo?.billing_address || billingAddress?.address_line1 || '',
          billing_city: cachedData?.basicInfo?.billing_city || billingAddress?.city || '',
          billing_state: cachedData?.basicInfo?.billing_state || billingAddress?.state || '',
          billing_pincode: cachedData?.basicInfo?.billing_pincode || billingAddress?.pincode || '',
        },
        panDetails: {
          ...INITIAL_FORM_DATA.panDetails,
          pan_number: cachedData?.panDetails?.pan_number || supplierData.pan || '',
          full_name: cachedData?.panDetails?.full_name || '',
          dob: cachedData?.panDetails?.dob || '',
          less_info: cachedData?.panDetails?.less_info || false,
          pan_verified: cachedData?.panDetails?.pan_verified || false,
          pan_document: cachedData?.panDetails?.pan_document || null,
        },
        gstInfo: {
          ...INITIAL_FORM_DATA.gstInfo,
          gst_status: cachedData?.gstInfo?.gst_status || gstStatus || '',
          gst_number: cachedData?.gstInfo?.gst_number || supplierData.gstin || '',
          gst_document: cachedData?.gstInfo?.gst_document || null,
        },
        bankAccount: {
          ...INITIAL_FORM_DATA.bankAccount,
          ...(bankEntry && !cachedData?.bankAccount?.account_number ? {
            account_name: bankEntry.account_holder_name || '',
            account_number: bankEntry.account_number || '',
            confirm_account_number: bankEntry.account_number || '',
            ifsc_code: bankEntry.ifsc_code || '',
            bank_name: bankEntry.bank_name || '',
            branch_name: bankEntry.branch_name || '',
            micr: bankEntry.micr || '',
          } : {}),
          ...(cachedData?.bankAccount || {}),
        },
        msmeStatus: {
          ...INITIAL_FORM_DATA.msmeStatus,
          msme_status: cachedData?.msmeStatus?.msme_status || msmeStatus,
          msme_number: cachedData?.msmeStatus?.msme_number || (supplierData.custom_msme__udyam_number || supplierData.custom_msme_registration_no) || '',
          msme_type: cachedData?.msmeStatus?.msme_type || (supplierData.custom_msme_type as 'Micro' | 'Small' | 'Medium' | '') || '',
          verification_data: cachedData?.msmeStatus?.verification_data || msmeVerificationData,
          msme_document: cachedData?.msmeStatus?.msme_document || null,
        },
        drugLicense: {
          ...INITIAL_FORM_DATA.drugLicense,
          drug_license_status: cachedData?.drugLicense?.drug_license_status || drugLicenseStatus,
          drug_license_number: cachedData?.drugLicense?.drug_license_number || (supplierData.custom_drug_license_no || '').trim(),
          drug_license_document: cachedData?.drugLicense?.drug_license_document || null,
        },
        contactInformation: {
          ...INITIAL_FORM_DATA.contactInformation,
          transaction_name: cachedData?.contactInformation?.transaction_name || supplierData.custom_transaction_contact_name || '',
          transaction_contact: cachedData?.contactInformation?.transaction_contact || supplierData.custom_transaction_contact || '',
          transaction_email: cachedData?.contactInformation?.transaction_email || supplierData.custom_transaction_email || '',
          escalation_name: cachedData?.contactInformation?.escalation_name || supplierData.custom_escalation_contact_name || '',
          escalation_role: cachedData?.contactInformation?.escalation_role || mapRole(supplierData.custom_escalation_role),
          escalation_contact: cachedData?.contactInformation?.escalation_contact || supplierData.custom_escalation_contact || '',
          escalation_email: cachedData?.contactInformation?.escalation_email || supplierData.custom_escalation_email || '',
          additional_contact2_name: cachedData?.contactInformation?.additional_contact2_name || supplierData.custom_contact_name_2 || '',
          additional_contact2_role: cachedData?.contactInformation?.additional_contact2_role || mapRole(supplierData.custom_role_2),
          additional_contact2: cachedData?.contactInformation?.additional_contact2 || supplierData.custom_contact_2 || '',
          additional_contact2_email: cachedData?.contactInformation?.additional_contact2_email || supplierData.custom_email_2 || '',
          additional_contact_name: cachedData?.contactInformation?.additional_contact_name || supplierData.custom_contact_name_3 || '',
          additional_contact_role: cachedData?.contactInformation?.additional_contact_role || mapRole(supplierData.custom_role_3),
          additional_contact: cachedData?.contactInformation?.additional_contact || supplierData.custom_contact_3 || '',
          additional_contact_email: cachedData?.contactInformation?.additional_contact_email || supplierData.custom_email_3 || '',
        },
        commercialDetails: {
          ...INITIAL_FORM_DATA.commercialDetails,
          credit_days: cachedData?.commercialDetails?.credit_days || supplierData.custom_credit_days_from_delivery_date || '45',
          delivery: cachedData?.commercialDetails?.delivery || supplierData.custom_delivery || 'At our works at your cost',
          discount_basis: cachedData?.commercialDetails?.discount_basis || (supplierData.custom_discount_ as 'PTS' | 'PTR' | 'MRP' | '') || '',
          invoice_discount_type: cachedData?.commercialDetails?.invoice_discount_type || (supplierData.custom_invoice_discount_type as 'On Invoice' | 'Off Invoice' | '') || '',
          invoice_discount_percentage: cachedData?.commercialDetails?.invoice_discount_percentage || (supplierData.custom_invoice_discount_ != null ? String(supplierData.custom_invoice_discount_) : ''),
          is_authorized_distributor: cachedData?.commercialDetails?.is_authorized_distributor || (supplierData.custom_manufacturers_authorized_distributor as 'Yes' | 'No' | '') || '',
          authorized_distributors: cachedData?.commercialDetails?.authorized_distributors || (supplierData.custom_authorized_distributors || []).map(d => ({
            manufacturer_name: d.manufacturer_name || '',
            document: null,
          })),
          return_non_moving: cachedData?.commercialDetails?.return_non_moving || supplierData.custom_return_policy__non_moving || '100',
          return_short_expiry_percentage: cachedData?.commercialDetails?.return_short_expiry_percentage || (supplierData.custom_return_policy__short_expiry_less_than_90_days_ != null ? String(supplierData.custom_return_policy__short_expiry_less_than_90_days_) : ''),
          return_damage_type: cachedData?.commercialDetails?.return_damage_type || (supplierData.custom_return_policy__damage as 'Replacement' | '100% CN' | '') || '',
          return_expired_percentage: cachedData?.commercialDetails?.return_expired_percentage || (supplierData.custom_return_policy__expired_ != null ? String(supplierData.custom_return_policy__expired_) : ''),
        },
        selfDeclaration: {
          ...INITIAL_FORM_DATA.selfDeclaration,
          self_declaration_document: cachedData?.selfDeclaration?.self_declaration_document || null,
        },
        termsAccepted: cachedData?.termsAccepted || false,
        signatureData: cachedData?.signatureData || '',
      };

      set({
        supplierData,
        formData: mergedFormData,
        panVerificationStatus: mergedFormData.panDetails.pan_verified ? 'success' : null,
        isLoading: false,
      });

      // Save merged data to cache
      saveToCache(uhid, mergedFormData);
    } catch (error) {
      set({
        isLoading: false,
        error: error instanceof Error ? error.message : 'Failed to load supplier data',
      });
    }
  },

  submitForm: async () => {
    const { supplierName, supplierId, formData } = get();

    if (!supplierName) {
      return { success: false, message: 'No supplier ID found' };
    }

    set({ isSubmitting: true, error: null });

    try {
      // Re-check link status before submit (prevents expired link submission)
      if (supplierId) {
        const statusCheck = await checkOnboardingStatus(supplierId);
        if (statusCheck.status !== 'valid') {
          set({ linkStatus: statusCheck.status, isSubmitting: false });
          return { success: false, message: 'Link has expired. Please request a new link.' };
        }
      }

      // Upload files first (no auth, via custom app)
      const fileUrls: Record<string, string> = {};

      const uploadIfExists = async (file: File | null | undefined, fieldName: string) => {
        if (file && supplierId) {
          try {
            const url = await uploadOnboardingFile(supplierId, file, fieldName);
            if (url) fileUrls[fieldName] = url;
          } catch { /* continue even if upload fails */ }
        }
      };

      await uploadIfExists(formData.panDetails.pan_document, 'pan_document');
      if (formData.gstInfo.gst_status === 'registered') {
        await uploadIfExists(formData.gstInfo.gst_document, 'gst_document');
      }
      await uploadIfExists(formData.drugLicense?.drug_license_document, 'drug_license_document');
      await uploadIfExists(formData.msmeStatus?.msme_document, 'msme_document');
      await uploadIfExists(formData.selfDeclaration?.self_declaration_document, 'self_declaration_document');

      // Upload signature as PNG
      if (formData.signatureData && supplierId) {
        try {
          const base64Data = formData.signatureData.split(',')[1];
          const byteArray = Uint8Array.from(atob(base64Data), c => c.charCodeAt(0));
          const blob = new Blob([byteArray], { type: 'image/png' });
          const signatureFile = new File([blob], `Signature_${Date.now()}.png`, { type: 'image/png' });
          const url = await uploadOnboardingFile(supplierId, signatureFile, 'signature');
          if (url) fileUrls.signature = url;
        } catch { /* continue */ }
      }

      // Upload authorized distributor documents
      const authorizedDistributors: Array<{ manufacturer_name: string; document_url: string }> = [];
      if (formData.commercialDetails?.is_authorized_distributor === 'Yes' && formData.commercialDetails.authorized_distributors) {
        for (const item of formData.commercialDetails.authorized_distributors) {
          let docUrl = '';
          if (item.document && supplierId) {
            try {
              docUrl = await uploadOnboardingFile(supplierId, item.document, 'authorized_distributor');
            } catch { /* continue */ }
          }
          authorizedDistributors.push({ manufacturer_name: item.manufacturer_name, document_url: docUrl });
        }
      }

      // Generate and upload supplier agreement PDF
      try {
        const { generateSupplierAgreementFile } = await import('@/utils/generatePDF');
        const { INITIAL_FORM_DATA: INIT } = await import('@/types/onboarding');
        const allFormData = {
          ...INIT,
          basicInfo: formData.basicInfo,
          panDetails: { ...INIT.panDetails, ...formData.panDetails },
          gstInfo: formData.gstInfo,
          bankAccount: formData.bankAccount,
          msmeStatus: formData.msmeStatus || INIT.msmeStatus,
          drugLicense: formData.drugLicense || INIT.drugLicense,
          contactInformation: formData.contactInformation || INIT.contactInformation,
          commercialDetails: formData.commercialDetails || INIT.commercialDetails,
          selfDeclaration: formData.selfDeclaration || INIT.selfDeclaration,
          termsAccepted: true,
          signatureData: formData.signatureData || '',
        };
        if (supplierId) {
          const agreementFile = await generateSupplierAgreementFile(allFormData as OnboardingFormData, supplierId);
          const agreementUrl = await uploadOnboardingFile(supplierId, agreementFile, 'supplier_agreement');
          if (agreementUrl) fileUrls.supplier_agreement = agreementUrl;
        }
      } catch { /* continue even if PDF fails */ }

      // Submit all data (no auth, via custom app)
      const result = await submitOnboardingViaApp(supplierId!, {
        basicInfo: formData.basicInfo,
        panDetails: { pan_number: formData.panDetails.pan_number },
        gstInfo: formData.gstInfo,
        bankAccount: formData.bankAccount,
        drugLicense: formData.drugLicense,
        msmeStatus: formData.msmeStatus,
        contactInformation: formData.contactInformation,
        commercialDetails: {
          ...formData.commercialDetails,
          authorized_distributors: undefined,
        },
        authorizedDistributors,
        fileUrls,
        signatureData: {
          timestamp: formData.signatureTimestamp ? new Date(formData.signatureTimestamp).toLocaleString('en-CA', { timeZone: 'Asia/Kolkata', hour12: false }).replace(',', '') : '',
          place: formData.signaturePlace || '',
        },
      });

      if (result.success) {
        // Clear cache on successful submission
        clearCache(supplierId);
        set({ isSubmitted: true, isSubmitting: false });
      } else {
        set({ error: result.message, isSubmitting: false });
      }

      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Submission failed';
      set({ error: message, isSubmitting: false });
      return { success: false, message };
    }
  },

  resetForm: () => {
    const state = get();
    // Clear cache when resetting
    clearCache(state.supplierId);
    set({
      currentStep: 1,
      formData: INITIAL_FORM_DATA,
      isSubmitted: false,
      isSubmitting: false,
      error: null,
      panVerificationStatus: null,
      gstVerificationStatus: null,
      bankVerificationStatus: null,
      msmeVerificationStatus: null,
    });
  },
}));
