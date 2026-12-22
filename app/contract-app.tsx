"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Branch,
  Agent,
  ContractRecord,
  Settings,
  TagRef,
  ContractFormPayload,
  EQUIPMENT_PRICES,
  detectBranchFromCode,
  agentBranchCode,
  directorBodyName,
  KHMER_TO_ENGLISH_PROVINCE,
} from "@/lib/shared";
import { composeKhmerAddress } from "@/lib/khmer";
import { resolveGazetteerAddress } from "@/lib/gazetteer";
import AddressCascadePicker from "./address-picker";
import TerminationForm from "./termination-form";
import WithdrawEquipmentForm from "./withdraw-equipment-form";
import ContractHistoryView from "./contract-history-view";
import SecurityLogsTab from "./security-logs-tab";

interface AuthUser {
  username: string;
  displayName: string;
  role: "admin" | "staff";
  branchCode?: string | null;
  createdAt?: string;
}

interface InitialData {
  today: string;
  branches: Branch[];
  settings: Settings;
  tag_reference: { new_template: TagRef[]; old_template: TagRef[] };
  recent_contracts: ContractRecord[];
  agents: Agent[];
  agents_count: number;
  current_user?: {
    username: string;
    displayName: string;
    role: string;
    branchCode?: string | null;
    exp?: number;
  } | null;
}

export default function ContractApp({ initialData }: { initialData: InitialData }) {
  const [activeTab, setActiveTab] = useState<string>("home");
  const [flowMode, setFlowMode] = useState<"NEW" | "OLD">("NEW");
  const [templateType, setTemplateType] = useState<"NEW" | "OLD">("NEW");
  const [contractLang, setContractLang] = useState<"kh" | "en">("kh");

  // Auth state
  const [currentUser, setCurrentUser] = useState<{
    username: string;
    displayName: string;
    role: string;
    branchCode?: string | null;
    exp?: number;
  } | null>(initialData.current_user || null);
  const [loginModalOpen, setLoginModalOpen] = useState<boolean>(false);
  const [loginUsername, setLoginUsername] = useState<string>("");
  const [loginPassword, setLoginPassword] = useState<string>("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState<boolean>(false);

  // User accounts management (in Settings when logged in)
  const [authUsers, setAuthUsers] = useState<AuthUser[]>([]);
  const [newUserUsername, setNewUserUsername] = useState<string>("");
  const [newUserDisplayName, setNewUserDisplayName] = useState<string>("");
  const [newUserPassword, setNewUserPassword] = useState<string>("");
  const [newUserRole, setNewUserRole] = useState<"admin" | "staff">("staff");
  const [newUserBranchCode, setNewUserBranchCode] = useState<string>("");

  // State caches
  const [branches, setBranches] = useState<Branch[]>(initialData.branches || []);
  const [agents, setAgents] = useState<Agent[]>(initialData.agents || []);
  const [recentContracts, setRecentContracts] = useState<ContractRecord[]>(
    initialData.recent_contracts || []
  );
  const [historyRefreshing, setHistoryRefreshing] = useState<boolean>(false);

  const refreshContractsHistory = async () => {
    setHistoryRefreshing(true);
    try {
      const res = await fetch("/api/contracts?limit=200", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setRecentContracts(data);
        }
      }
    } catch {
      // ignore
    } finally {
      setHistoryRefreshing(false);
    }
  };

  // Support deep-linking back to /?tab=history from /contracts/[id]
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (tabParam === "history" && currentUser) {
      setActiveTab("history");
      refreshContractsHistory();
    }
  }, []);
  const [settings, setSettings] = useState<Settings>(initialData.settings);
  const [today, setToday] = useState<string>(initialData.today || "");

  // Status banner
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  // Form Fields
  const [branchCode, setBranchCode] = useState<string>(branches[0]?.code || "MONA");
  const [contractNo, setContractNo] = useState<string>(branches[0]?.next_contract_no || "MONA011");
  const [contractDate, setContractDate] = useState<string>(initialData.today || "");
  const [signerType, setSignerType] = useState<"BRANCH_DIRECTOR" | "VICE_DIRECTOR">("BRANCH_DIRECTOR");
  const [viceDirectorName, setViceDirectorName] = useState<string>("Nguyen Hoang Trung");
  const [datePreview, setDatePreview] = useState<string>("");
  const [digitStyle, setDigitStyle] = useState<"khmer" | "latin">("khmer");
  const [agentId, setAgentId] = useState<number | null>(null);

  // Party B
  const [agentTitle, setAgentTitle] = useState<string>("លោក");
  const [nameKh, setNameKh] = useState<string>("");
  const [nameLatin, setNameLatin] = useState<string>("");
  const [idNumber, setIdNumber] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [email, setEmail] = useState<string>("");

  // Address
  const [addressMode, setAddressMode] = useState<"dropdown" | "manual">("dropdown");
  const [locationMatchesResidence, setLocationMatchesResidence] = useState<boolean>(true);
  const [houseNo, setHouseNo] = useState<string>("");
  const [street, setStreet] = useState<string>("");
  const [village, setVillage] = useState<string>("");
  const [commune, setCommune] = useState<string>("");
  const [district, setDistrict] = useState<string>("");
  const [province, setProvince] = useState<string>("");
  const [addressFull, setAddressFull] = useState<string>("");

  // Bank
  const [bankName, setBankName] = useState<string>("eMoney");
  const [bankAccountName, setBankAccountName] = useState<string>("");
  const [bankAccountNo, setBankAccountNo] = useState<string>("");

  // Equipment & Fixed Deposit
  const [fixedDeposit, setFixedDeposit] = useState<number>(50);
  const [eqPrinter, setEqPrinter] = useState<boolean>(false);
  const [eqScale, setEqScale] = useState<boolean>(false);
  const [eqBasket, setEqBasket] = useState<boolean>(false);

  // New Agent Contract photo attachments (converted to PDF & zipped with contract)
  type ContractPhoto = { dataUrl: string; width: number; height: number; name: string };
  const [idCardFrontPhoto, setIdCardFrontPhoto] = useState<ContractPhoto | null>(null);
  const [idCardBackPhoto, setIdCardBackPhoto] = useState<ContractPhoto | null>(null);
  const [emoneyPhoto, setEmoneyPhoto] = useState<ContractPhoto | null>(null);

  const readCompressedPhoto = (file: File): Promise<ContractPhoto> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Failed to read image"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid image file"));
        img.onload = () => {
          const maxDim = 1600;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
          }
          resolve({
            dataUrl: canvas.toDataURL("image/jpeg", 0.85),
            width: w,
            height: h,
            name: file.name,
          });
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });

  // Company (Old template)
  const [companyName, setCompanyName] = useState<string>("");
  const [companyLaw, setCompanyLaw] = useState<string>("");
  const [companyRegNo, setCompanyRegNo] = useState<string>("");
  const [companyRegDate, setCompanyRegDate] = useState<string>("");
  const [companyTaxNo, setCompanyTaxNo] = useState<string>("");
  const [companyAddress, setCompanyAddress] = useState<string>("");

  // Popup & Search
  const [popupOpen, setPopupOpen] = useState<boolean>(false);
  const [popupFilter, setPopupFilter] = useState<string>("");
  const [showAllPopupBranches, setShowAllPopupBranches] = useState<boolean>(false);
  const [agentSearchQuery, setAgentSearchQuery] = useState<string>("");
  const [searchedAgents, setSearchedAgents] = useState<Agent[]>(agents);

  // Branches Admin Form
  const [bCode, setBCode] = useState<string>("");
  const [bProvKh, setBProvKh] = useState<string>("");
  const [bDirKh, setBDirKh] = useState<string>("");
  const [bDirLatin, setBDirLatin] = useState<string>("");
  const [bFormat, setBFormat] = useState<"khmer" | "latin">("khmer");
  const [bSeq, setBSeq] = useState<number>(1);
  const [bAddrEn, setBAddrEn] = useState<string>("");
  const [bAddrKh, setBAddrKh] = useState<string>("");
  const [bPhone, setBPhone] = useState<string>("");

  // Direct Agent Form
  const [agEditId, setAgEditId] = useState<number | null>(null);
  const [agBranch, setAgBranch] = useState<string>(branches[0]?.code || "MONA");
  const [agCode, setAgCode] = useState<string>("");
  const [agNameKh, setAgNameKh] = useState<string>("");
  const [agNameLatin, setAgNameLatin] = useState<string>("");
  const [agIdNo, setAgIdNo] = useState<string>("");
  const [agPhone, setAgPhone] = useState<string>("");
  const [agBankName, setAgBankName] = useState<string>("eMoney");
  const [agBankAccName, setAgBankAccName] = useState<string>("");
  const [agBankNo, setAgBankNo] = useState<string>("");
  const [agSignDate, setAgSignDate] = useState<string>("");
  const [agAddr, setAgAddr] = useState<string>("");
  const [dbAgentSearch, setDbAgentSearch] = useState<string>("");
  const [agentsTotal, setAgentsTotal] = useState<number>(initialData.agents_count ?? initialData.agents.length);
  const [agentsHasMore, setAgentsHasMore] = useState<boolean>(
    initialData.agents.length < (initialData.agents_count ?? initialData.agents.length)
  );
  const [agentsLoadingMore, setAgentsLoadingMore] = useState<boolean>(false);
  const dbFetchSeqRef = useRef<number>(0);
  const dbFetchInFlightRef = useRef<boolean>(false);
  const dbSearchMountedRef = useRef<boolean>(false);

  const [searchedTotal, setSearchedTotal] = useState<number>(initialData.agents_count ?? initialData.agents.length);
  const [searchedHasMore, setSearchedHasMore] = useState<boolean>(
    initialData.agents.length < (initialData.agents_count ?? initialData.agents.length)
  );
  const [searchedLoading, setSearchedLoading] = useState<boolean>(false);
  const searchFetchSeqRef = useRef<number>(0);
  const searchFetchInFlightRef = useRef<boolean>(false);

  const fetchDbAgentsPage = async (offset: number, q: string, append: boolean) => {
    if (append && dbFetchInFlightRef.current) return;
    dbFetchInFlightRef.current = true;
    const seq = ++dbFetchSeqRef.current;
    setAgentsLoadingMore(true);
    try {
      const params = new URLSearchParams({
        paginated: "1",
        offset: String(offset),
        limit: "100",
      });
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/agents?${params.toString()}`);
      if (!res.ok || seq !== dbFetchSeqRef.current) return;
      const data = await res.json();
      const incoming: Agent[] = Array.isArray(data?.agents) ? data.agents : [];
      const total = typeof data?.total === "number" ? data.total : incoming.length;
      setAgents((prev) => {
        if (!append) return incoming;
        const seen = new Set(prev.map((a) => a.id));
        const merged = [...prev];
        for (const item of incoming) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
      setAgentsTotal(total);
      setAgentsHasMore(Boolean(data?.hasMore));
    } catch {
      // ignore network error
    } finally {
      if (seq === dbFetchSeqRef.current) {
        setAgentsLoadingMore(false);
        dbFetchInFlightRef.current = false;
      }
    }
  };

  const fetchSearchedAgentsPage = async (offset: number, q: string, append: boolean) => {
    if (append && searchFetchInFlightRef.current) return;
    searchFetchInFlightRef.current = true;
    const seq = ++searchFetchSeqRef.current;
    setSearchedLoading(true);
    try {
      const params = new URLSearchParams({
        paginated: "1",
        offset: String(offset),
        limit: "100",
      });
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/agents?${params.toString()}`);
      if (!res.ok || seq !== searchFetchSeqRef.current) return;
      const data = await res.json();
      const incoming: Agent[] = Array.isArray(data?.agents) ? data.agents : [];
      const total = typeof data?.total === "number" ? data.total : incoming.length;
      setSearchedAgents((prev) => {
        if (!append) return incoming;
        const seen = new Set(prev.map((a) => a.id));
        const merged = [...prev];
        for (const item of incoming) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
      setSearchedTotal(total);
      setSearchedHasMore(Boolean(data?.hasMore));
    } catch {
      // ignore network error
    } finally {
      if (seq === searchFetchSeqRef.current) {
        setSearchedLoading(false);
        searchFetchInFlightRef.current = false;
      }
    }
  };

  useEffect(() => {
    if (!dbSearchMountedRef.current) {
      dbSearchMountedRef.current = true;
      return;
    }
    if (!currentUser) return;
    const timer = setTimeout(() => {
      fetchDbAgentsPage(0, dbAgentSearch, false);
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dbAgentSearch, currentUser]);

  // Preview panel & generated files
  const [previewData, setPreviewData] = useState<any>(null);
  const [previewTab, setPreviewTab] = useState<"kh" | "en">("kh");
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [generateLoading, setGenerateLoading] = useState<boolean>(false);
  const [generateStage, setGenerateStage] = useState<string>("");
  const [pdfZip, setPdfZip] = useState<{ url: string; name: string } | null>(null);
  const [generatedFiles, setGeneratedFiles] = useState<{
    khUrl: string;
    khName: string;
    enUrl: string;
    enName: string;
    zipUrl: string;
    zipName: string;
    depositReceiptUrl?: string;
    depositReceiptName?: string;
    idCardPdfUrl?: string;
    idCardPdfName?: string;
    emoneyPdfUrl?: string;
    emoneyPdfName?: string;
  } | null>(null);

  const latinManuallyEdited = useRef<boolean>(false);
  const bankAccountManuallyEdited = useRef<boolean>(false);
  const addressManuallyEdited = useRef<boolean>(false);

  const showStatus = (text: string, isError = false) => {
    setStatusMsg({ text, isError });
    setTimeout(() => setStatusMsg(null), 7000);
  };

  const selectedBranchObj = branches.find((b) => b.code === branchCode) || branches[0];

  // Auto-compose address full
  const syncAddressFull = (overrideParts?: Partial<{
    house_no: string;
    street: string;
    village: string;
    commune: string;
    district: string;
    province: string;
  }>) => {
    addressManuallyEdited.current = false;
    const comp = composeKhmerAddress({
      house_no: overrideParts?.house_no !== undefined ? overrideParts.house_no : houseNo,
      street: overrideParts?.street !== undefined ? overrideParts.street : street,
      village: overrideParts?.village !== undefined ? overrideParts.village : village,
      commune: overrideParts?.commune !== undefined ? overrideParts.commune : commune,
      district: overrideParts?.district !== undefined ? overrideParts.district : district,
      province: overrideParts?.province !== undefined ? overrideParts.province : province,
    });
    setAddressFull(comp);
  };

  const handleAddressPartChange = (
    field: "houseNo" | "street" | "village" | "commune" | "district" | "province",
    value: string
  ) => {
    let nextHouse = houseNo;
    let nextStreet = street;
    let nextVillage = village;
    let nextCommune = commune;
    let nextDistrict = district;
    let nextProvince = province;

    if (field === "houseNo") { setHouseNo(value); nextHouse = value; }
    else if (field === "street") { setStreet(value); nextStreet = value; }
    else if (field === "village") { setVillage(value); nextVillage = value; }
    else if (field === "commune") { setCommune(value); nextCommune = value; }
    else if (field === "district") { setDistrict(value); nextDistrict = value; }
    else if (field === "province") { setProvince(value); nextProvince = value; }

    syncAddressFull({
      house_no: nextHouse,
      street: nextStreet,
      village: nextVillage,
      commune: nextCommune,
      district: nextDistrict,
      province: nextProvince,
    });
  };

  const handleProvinceSelect = (newProv: string) => {
    setProvince(newProv);
    setDistrict("");
    setCommune("");
    setVillage("");
    syncAddressFull({
      province: newProv,
      district: "",
      commune: "",
      village: "",
    });
  };

  const handleDistrictSelect = (newDist: string) => {
    setDistrict(newDist);
    setCommune("");
    setVillage("");
    syncAddressFull({
      district: newDist,
      commune: "",
      village: "",
    });
  };

  const handleCommuneSelect = (newComm: string) => {
    setCommune(newComm);
    setVillage("");
    syncAddressFull({
      commune: newComm,
      village: "",
    });
  };

  const handleVillageSelect = (newVil: string) => {
    setVillage(newVil);
    syncAddressFull({
      village: newVil,
    });
  };

  useEffect(() => {
    if (!addressManuallyEdited.current) {
      const comp = composeKhmerAddress({
        house_no: houseNo,
        street: street,
        village: village,
        commune: commune,
        district: district,
        province: province,
      });
      setAddressFull(comp);
    }
  }, [houseNo, street, village, commune, district, province]);

  // Transliterate date preview
  useEffect(() => {
    if (!contractDate) return;
    fetch(`/api/transliterate?date_str=${encodeURIComponent(contractDate)}&template_type=${templateType}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.date_info) setDatePreview(d.date_info.full_preview);
      })
      .catch(() => {});
  }, [contractDate, templateType]);

  const onKhmerNameChange = (val: string) => {
    setNameKh(val);
  };

  const onContractNoChange = (val: string) => {
    const upper = val.toUpperCase();
    setContractNo(upper);
    setPopupFilter(upper);
    const det = detectBranchFromCode(upper, branches);
    if (!currentUser?.branchCode && det && det !== branchCode && branches.some((b) => b.code === det)) {
      setBranchCode(det);
    }
    if (flowMode === "OLD") {
      const exact = agents.find((ag) => ag.agent_code?.toUpperCase() === upper.trim());
      if (exact) {
        fillFormFromAgent(exact, false);
      }
    }
  };

  const onBranchChange = (code: string) => {
    setBranchCode(code);
    const b = branches.find((x) => x.code === code);
    if (!b) return;

    if (flowMode === "OLD") {
      const bAgents = agents.filter((ag) => agentBranchCode(ag, branches) === code);
      if (bAgents.length > 0) {
        fillFormFromAgent(bAgents[0], true);
      } else {
        setContractNo(b.next_contract_no || `${b.code}001`);
      }
    } else {
      setContractNo(b.next_contract_no || `${b.code}001`);
      if (!province || province !== b.province_kh) {
        setProvince(b.province_kh);
      }
    }
  };

  const openContractFlow = (type: "NEW" | "OLD", lang?: "kh" | "en") => {
    setFlowMode(type);
    setTemplateType("NEW");
    if (lang) setContractLang(lang);
    setActiveTab("form");
    setPreviewData(null);
    setIdCardFrontPhoto(null);
    setIdCardBackPhoto(null);
    setEmoneyPhoto(null);
    setDigitStyle(settings.new_digit_style);
    setEqPrinter(false);
    if (!contractDate) setContractDate(today);

    const b = branches.find((x) => x.code === branchCode) || branches[0];
    if (b) {
      if (type === "NEW") {
        setContractNo(b.next_contract_no || `${b.code}001`);
      }
    }
  };

  const switchTemplateType = (nextType: "NEW" | "OLD") => {
    setTemplateType(nextType);
    setDigitStyle(nextType === "OLD" ? settings.old_digit_style : settings.new_digit_style);
    if (nextType === "OLD") {
      setEqPrinter(true);
    }
    setPreviewData(null);
  };

  const fillFormFromAgent = (ag: Agent, closePopup = true) => {
    latinManuallyEdited.current = true;
    bankAccountManuallyEdited.current = true;
    addressManuallyEdited.current = Boolean(ag.address_full);
    setAgentId(ag.id || null);

    const agCodeVal = (ag.agent_code || "").trim().toUpperCase();
    if (agCodeVal) setContractNo(agCodeVal);

    if (ag.sign_date && ag.sign_date.trim()) {
      setContractDate(ag.sign_date.trim());
    }

    const agBr = agentBranchCode(ag, branches);
    if (!currentUser?.branchCode && agBr && branches.some((b) => b.code === agBr)) {
      setBranchCode(agBr);
    }

    setNameKh(ag.name_kh || "");
    setNameLatin(ag.name_latin || "");
    setIdNumber(ag.id_number || "");
    setPhone(ag.phone || "");
    setEmail(ag.email || "");
    const resolvedAddr = resolveGazetteerAddress({
      house_no: ag.house_no,
      street: ag.street,
      village: ag.village,
      commune: ag.commune,
      district: ag.district,
      province: ag.province,
      address_full: ag.address_full,
    });
    const nextHouseNo = resolvedAddr.house_no || ag.house_no || "";
    const nextStreet = resolvedAddr.street || ag.street || "";
    const nextVillage = resolvedAddr.village || ag.village || "";
    const nextCommune = resolvedAddr.commune || ag.commune || "";
    const nextDistrict = resolvedAddr.district || ag.district || "";
    const nextProvince = resolvedAddr.province || ag.province || "";

    setHouseNo(nextHouseNo);
    setStreet(nextStreet);
    setVillage(nextVillage);
    setCommune(nextCommune);
    setDistrict(nextDistrict);
    setProvince(nextProvince);

    const hasKhmerAddr = /[\u1780-\u17FF]/.test(ag.address_full || "");
    if (!ag.address_full || (!hasKhmerAddr && resolvedAddr.province && resolvedAddr.district)) {
      const composed = composeKhmerAddress({
        house_no: nextHouseNo,
        street: nextStreet,
        village: nextVillage,
        commune: nextCommune,
        district: nextDistrict,
        province: nextProvince,
      });
      setAddressFull(composed || ag.address_full || "");
    } else {
      setAddressFull(ag.address_full || "");
    }
    setBankName(ag.bank_name || "eMoney");
    setBankAccountName(ag.bank_account_name || ag.name_latin || "");
    setBankAccountNo(ag.bank_account_no || "");
    setCompanyName(ag.company_name || "");
    setCompanyLaw(ag.company_law || "");
    setCompanyRegNo(ag.company_reg_no || "");
    setCompanyRegDate(ag.company_reg_date || "");
    setCompanyTaxNo(ag.company_tax_no || "");
    setCompanyAddress(ag.company_address || "");

    if (closePopup) setPopupOpen(false);
    showStatus(`បានទាញយកព័ត៌មានភ្នាក់ងារ «${ag.name_kh}» (កូដភ្នាក់ងារ៖ ${agCodeVal || "-"}) រួចរាល់។`);
  };

  const resetForm = () => {
    latinManuallyEdited.current = false;
    bankAccountManuallyEdited.current = false;
    addressManuallyEdited.current = false;
    setAgentId(null);
    setAgentTitle("លោក");
    setNameKh("");
    setNameLatin("");
    setIdNumber("");
    setPhone("");
    setEmail("");
    setHouseNo("");
    setStreet("");
    setVillage("");
    setCommune("");
    setDistrict("");
    setProvince("");
    setAddressFull("");
    setBankName("eMoney");
    setBankAccountName("");
    setBankAccountNo("");
    setCompanyName("");
    setCompanyLaw("");
    setCompanyRegNo("");
    setCompanyRegDate("");
    setCompanyTaxNo("");
    setCompanyAddress("");
    setEqPrinter(templateType === "OLD");
    setEqScale(false);
    setEqBasket(false);
    setFixedDeposit(50);
    setContractDate(today || initialData.today || "");
    setSignerType("BRANCH_DIRECTOR");

    const b = branches.find((x) => x.code === branchCode) || branches[0];
    if (b) {
      setContractNo(b.next_contract_no || `${b.code}001`);
    }
  };

  const loadSamplePreset = (type: "NEW" | "OLD") => {
    openContractFlow(type);
    addressManuallyEdited.current = false;
    const targetBr = currentUser?.branchCode || (type === "NEW" ? "MONA" : "PNPA");
    setBranchCode(targetBr);
    const currBrObj = branches.find((x) => x.code === targetBr);
    const targetContractNo = currentUser?.branchCode
      ? currBrObj?.next_contract_no || `${targetBr}001`
      : type === "NEW"
      ? "MONA011"
      : "PNPA010";

    if (type === "NEW") {
      setContractDate("19/10/2026");
      setContractNo(targetContractNo);
      setNameKh("ប៉ា ចំរើន");
      setNameLatin("Pa Chamroun");
      setIdNumber("230067812");
      setPhone("060363691");
      setStreet("៧៦");
      setVillage("ពូហ្យាម");
      setCommune("សែនមនោរម្យ");
      setDistrict("អូរាំង");
      setProvince("មណ្ឌលគិរី");
      setAddressFull("ផ្លូវ៧៦ ភូមិពូហ្យាម ឃុំ សែនមនោរម្យ ស្រុកអូរាំង ខេត្តមណ្ឌលគិរី");
      setBankName("eMoney");
      setBankAccountName("Pa Chamroun");
      setBankAccountNo("060363691");
      setEqPrinter(true);
      setEqScale(true);
      setEqBasket(false);
    } else {
      setContractDate("01/05/2026");
      setContractNo(targetContractNo);
      setNameKh("ស៊ីម វិចិត្រ");
      setNameLatin("Sim Vichet");
      setIdNumber("110512075(01)");
      setPhone("0978850091");
      setEmail("skan1711@gmail.com");
      setHouseNo("12");
      setStreet("123");
      setVillage("ព្រៃឈើទាល");
      setCommune("អង្គរជ័យ");
      setDistrict("អង្គរជ័យ");
      setProvince("កំពត");
      setAddressFull("ផ្ទះលេខ12 ផ្លូវ 123 ភូមិ​ព្រៃឈើទាល ឃុំ​អង្គរជ័យ ស្រុក​អង្គរជ័យ ខេត្ត​កំពត");
      setBankName("eMoney");
      setBankAccountName("Sim Vichet");
      setBankAccountNo("855978850091");
      setEqPrinter(true);
      setEqScale(true);
      setEqBasket(false);
    }
  };

  const collectPayload = (): ContractFormPayload => {
    const normalizedContractNo = contractNo.trim().toUpperCase();
    return {
      template_type: templateType,
      lang: contractLang,
      branch_code: branchCode,
      contract_no: normalizedContractNo,
      agent_code: normalizedContractNo,
      contract_date: contractDate,
      signer_type: signerType,
      vice_director_name: viceDirectorName,
      digit_style: digitStyle,
      agent_id: agentId,
      agent_title: agentTitle,
      name_kh: nameKh,
      name_latin: nameLatin,
      id_number: idNumber,
      phone: phone,
      email: email,
      house_no: houseNo,
      street: street,
      village: village,
      commune: commune,
      district: district,
      province: province,
      address_full: addressFull,
      bank_name: bankName,
      bank_account_name: bankAccountName,
      bank_account_no: bankAccountNo,
      eq_printer: eqPrinter,
      eq_scale: eqScale,
      eq_basket: eqBasket,
      fixed_deposit: Number.isFinite(fixedDeposit) ? Math.max(0, fixedDeposit) : 0,
      company_name: companyName,
      company_law: companyLaw,
      company_reg_no: companyRegNo,
      company_reg_date: companyRegDate,
      company_tax_no: companyTaxNo,
      company_address: companyAddress,
    };
  };

  const handlePreview = async () => {
    setPreviewLoading(true);
    try {
      const payload = collectPayload();
      const res = await fetch("/api/contracts/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showStatus(data.detail || "មានបញ្ហាក្នុងការមើលឡើងវិញ", true);
        return;
      }
      setPreviewData(data);
    } catch (err: any) {
      showStatus("កំហុស៖ " + err.message, true);
    } finally {
      setPreviewLoading(false);
    }
  };

  const dataUriToBlobUrl = (url: string): string => {
    if (!url || !url.startsWith("data:")) return url;
    try {
      const [meta, b64] = url.split(",");
      const mimeMatch = meta.match(/data:([^;]+)/);
      const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return URL.createObjectURL(new Blob([bytes], { type: mime }));
    } catch {
      return url;
    }
  };

  const triggerDownload = (url: string, filename: string, keepUrl = false) => {
    const isData = url.startsWith("data:");
    const href = isData ? dataUriToBlobUrl(url) : url;
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (!keepUrl && isData && href.startsWith("blob:")) {
      setTimeout(() => URL.revokeObjectURL(href), 5000);
    }
  };

  // Render a .docx (blob URL / data URL) into a real PDF Blob entirely in the browser.
  // Works on Vercel where no LibreOffice is available, and keeps Khmer glyphs intact
  // because the browser itself shapes the text before it is rasterised.
  const renderDocxToPdfBlob = async (docxUrl: string): Promise<Blob> => {
    const [{ renderAsync }, html2canvasMod, jspdfMod] = await Promise.all([
      import("docx-preview"),
      import("html2canvas"),
      import("jspdf"),
    ]);
    const html2canvas = html2canvasMod.default;
    const { jsPDF } = jspdfMod;

    const resp = await fetch(docxUrl);
    const blob = await resp.blob();

    const host = document.createElement("div");
    host.style.position = "fixed";
    host.style.left = "-100000px";
    host.style.top = "0";
    host.style.background = "#ffffff";
    host.style.zIndex = "-1";
    const styleEl = document.createElement("div");
    const bodyEl = document.createElement("div");
    host.appendChild(styleEl);
    host.appendChild(bodyEl);
    document.body.appendChild(host);

    try {
      await renderAsync(blob, bodyEl, styleEl, {
        inWrapper: true,
        breakPages: true,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreLastRenderedPageBreak: false,
        useBase64URL: true,
        renderHeaders: true,
        renderFooters: true,
      });

      const wrapper = bodyEl.querySelector(".docx-wrapper") as HTMLElement | null;
      if (wrapper) {
        wrapper.style.background = "#ffffff";
        wrapper.style.padding = "0";
      }

      // Wait for fonts & embedded images
      if ((document as any).fonts?.ready) {
        await (document as any).fonts.ready;
      }
      const imgs = Array.from(bodyEl.querySelectorAll("img"));
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((res) => {
                img.onload = () => res();
                img.onerror = () => res();
              })
        )
      );
      await new Promise((r) => setTimeout(r, 200));

      const pages = Array.from(bodyEl.querySelectorAll("section.docx")) as HTMLElement[];
      const targets = pages.length > 0 ? pages : [bodyEl];

      const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();

      for (let i = 0; i < targets.length; i++) {
        const el = targets[i];
        el.style.boxShadow = "none";
        el.style.margin = "0";
        const canvas = await html2canvas(el, {
          scale: 2,
          backgroundColor: "#ffffff",
          useCORS: true,
          logging: false,
        });
        const imgData = canvas.toDataURL("image/jpeg", 0.92);
        const ratio = canvas.height / canvas.width;
        let w = pageW;
        let h = pageW * ratio;
        if (h > pageH) {
          h = pageH;
          w = pageH / ratio;
        }
        if (i > 0) pdf.addPage();
        pdf.addImage(imgData, "JPEG", (pageW - w) / 2, 0, w, h);
      }

      return pdf.output("blob");
    } finally {
      document.body.removeChild(host);
    }
  };

  const dataUriToBytes = (url: string): Uint8Array => {
    const b64 = url.split(",")[1] || "";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };

  const buildPdfZipAndDownload = async (
    data: any,
    files: { khUrl: string; khName: string; enUrl: string; enName: string }
  ) => {
    const PizZip = (await import("pizzip")).default;
    const zip = new PizZip();

    const khPdfName = (data.pdf_filename_kh as string) || files.khName.replace(/\.docx$/i, ".pdf");
    const enPdfName = (data.pdf_filename_en as string) || files.enName.replace(/\.docx$/i, ".pdf");

    // Khmer PDF
    if (data.pdf_base64_kh) {
      zip.file(khPdfName, dataUriToBytes(data.pdf_base64_kh));
    } else if (files.khUrl) {
      const b = await renderDocxToPdfBlob(files.khUrl);
      zip.file(khPdfName, new Uint8Array(await b.arrayBuffer()));
    }

    // English PDF
    if (data.pdf_base64_en) {
      zip.file(enPdfName, dataUriToBytes(data.pdf_base64_en));
    } else if (files.enUrl) {
      const b = await renderDocxToPdfBlob(files.enUrl);
      zip.file(enPdfName, new Uint8Array(await b.arrayBuffer()));
    }

    // Deposit Receipt & Photo PDFs
    if (data.deposit_receipt_pdf_base64 && data.deposit_receipt_pdf_filename) {
      zip.file(data.deposit_receipt_pdf_filename, dataUriToBytes(data.deposit_receipt_pdf_base64));
    }
    if (data.id_card_pdf_base64 && data.id_card_pdf_filename) {
      zip.file(data.id_card_pdf_filename, dataUriToBytes(data.id_card_pdf_base64));
    }
    if (data.emoney_pdf_base64 && data.emoney_pdf_filename) {
      zip.file(data.emoney_pdf_filename, dataUriToBytes(data.emoney_pdf_base64));
    }

    const zipBlob = zip.generate({ type: "blob", mimeType: "application/zip" }) as Blob;
    const zipName = khPdfName.replace(/_KH\.pdf$/i, "_KH_EN_PDF.zip").replace(/\.pdf$/i, "_PDF.zip");
    const zipUrl = URL.createObjectURL(zipBlob);
    triggerDownload(zipUrl, zipName, true);
    setPdfZip((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return { url: zipUrl, name: zipName };
    });
  };

  const generateInFlightRef = useRef(false);

  const handleGenerate = async (target: "both" | "pdf" = "both") => {
    if (generateInFlightRef.current) return;
    if (!nameKh.trim() || !idNumber.trim() || !phone.trim() || !addressFull.trim()) {
      showStatus("សូមបំពេញ ឈ្មោះខ្មែរ, លេខអត្តសញ្ញាណប័ណ្ណ, លេខទូរស័ព្ទ និង អាសយដ្ឋានពេញលេញ ជាមុនសិន។", true);
      return;
    }
    const isPdfTarget = target === "pdf";

    generateInFlightRef.current = true;
    setGenerateLoading(true);
    setGenerateStage("កំពុងបង្កើតកិច្ចសន្យា...");
    try {
      const payload = {
        ...collectPayload(),
        id_card_front_photo: flowMode === "NEW" ? idCardFrontPhoto : null,
        id_card_back_photo: flowMode === "NEW" ? idCardBackPhoto : null,
        emoney_account_photo: flowMode === "NEW" ? emoneyPhoto : null,
        need_pdf: isPdfTarget,
        pdf_lang: "both",
        client_zip: true,
      };
      const res = await fetch("/api/contracts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showStatus(data.detail || "មិនអាចបង្កើតកិច្ចសន្យាបានទេ", true);
        return;
      }
      if (data.branches) setBranches(data.branches);
      if (data.agent) {
        setAgents((prev) => [data.agent, ...prev.filter((a) => a.id !== data.agent.id)]);
      }
      if (data.contract) {
        setRecentContracts((prev) => [data.contract, ...prev]);
      }

      setGenerateStage("កំពុងរៀបចំឯកសារទាញយក...");

      // Revoke previous blob URLs
      if (generatedFiles) {
        [
          generatedFiles.khUrl,
          generatedFiles.enUrl,
          generatedFiles.zipUrl,
          generatedFiles.depositReceiptUrl,
          generatedFiles.idCardPdfUrl,
          generatedFiles.emoneyPdfUrl,
        ].forEach((u) => {
          if (u && u.startsWith("blob:")) URL.revokeObjectURL(u);
        });
      }

      const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      const PDF_MIME = "application/pdf";
      const khName = data.docx_filename_kh || "contract_KH.docx";
      const enName = data.docx_filename_en || "contract_EN.docx";
      const zipName = data.zip_filename || "contracts_KH_EN.zip";

      // Decode each DOCX/PDF base64 once and reuse bytes for both individual links and client-side ZIP
      const khBytes = data.docx_base64_kh ? dataUriToBytes(data.docx_base64_kh) : null;
      const enBytes = data.docx_base64_en ? dataUriToBytes(data.docx_base64_en) : null;
      const depositBytes = data.deposit_receipt_pdf_base64
        ? dataUriToBytes(data.deposit_receipt_pdf_base64)
        : null;
      const idCardBytes = data.id_card_pdf_base64 ? dataUriToBytes(data.id_card_pdf_base64) : null;
      const emoneyBytes = data.emoney_pdf_base64 ? dataUriToBytes(data.emoney_pdf_base64) : null;

      const khUrl = khBytes ? URL.createObjectURL(new Blob([khBytes.buffer as ArrayBuffer], { type: DOCX_MIME })) : "";
      const enUrl = enBytes ? URL.createObjectURL(new Blob([enBytes.buffer as ArrayBuffer], { type: DOCX_MIME })) : "";
      const depositReceiptUrl = depositBytes
        ? URL.createObjectURL(new Blob([depositBytes.buffer as ArrayBuffer], { type: PDF_MIME }))
        : undefined;
      const idCardPdfUrl = idCardBytes
        ? URL.createObjectURL(new Blob([idCardBytes.buffer as ArrayBuffer], { type: PDF_MIME }))
        : undefined;
      const emoneyPdfUrl = emoneyBytes
        ? URL.createObjectURL(new Blob([emoneyBytes.buffer as ArrayBuffer], { type: PDF_MIME }))
        : undefined;

      let zipUrl = "";
      if (data.zip_base64) {
        zipUrl = dataUriToBlobUrl(data.zip_base64);
      } else if (khBytes || enBytes || depositBytes || idCardBytes || emoneyBytes) {
        const PizZip = (await import("pizzip")).default;
        const zip = new PizZip();
        if (khBytes) zip.file(khName, khBytes);
        if (enBytes) zip.file(enName, enBytes);
        if (depositBytes && data.deposit_receipt_pdf_filename) {
          zip.file(data.deposit_receipt_pdf_filename, depositBytes);
        }
        if (idCardBytes && data.id_card_pdf_filename) {
          zip.file(data.id_card_pdf_filename, idCardBytes);
        }
        if (emoneyBytes && data.emoney_pdf_filename) {
          zip.file(data.emoney_pdf_filename, emoneyBytes);
        }
        const zipBlob = zip.generate({
          type: "blob",
          mimeType: "application/zip",
          compression: "STORE",
        }) as Blob;
        zipUrl = URL.createObjectURL(zipBlob);
      }

      const nextFiles = {
        khUrl,
        khName,
        enUrl,
        enName,
        zipUrl,
        zipName,
        depositReceiptUrl,
        depositReceiptName: data.deposit_receipt_pdf_filename || undefined,
        idCardPdfUrl,
        idCardPdfName: data.id_card_pdf_filename || undefined,
        emoneyPdfUrl,
        emoneyPdfName: data.emoney_pdf_filename || undefined,
      };
      setGeneratedFiles(nextFiles);

      if (isPdfTarget) {
        setGenerateStage("កំពុងបម្លែងជា PDF (ខ្មែរ និង English)...");
        await buildPdfZipAndDownload(data, nextFiles);
        showStatus(`បានបង្កើត PDF កិច្ចសន្យាលេខ ${data.contract?.contract_no} (ខ្មែរ និង English) ក្នុងឯកសារ .zip ដោយជោគជ័យ!`);
      } else {
        if (nextFiles.zipUrl) {
          triggerDownload(nextFiles.zipUrl, nextFiles.zipName, true);
        } else if (nextFiles.khUrl) {
          triggerDownload(nextFiles.khUrl, nextFiles.khName, true);
        }
        showStatus(`បានបង្កើតកិច្ចសន្យាលេខ ${data.contract?.contract_no} និងរក្សាទុកភ្នាក់ងារ «${data.agent?.name_kh}» ដោយជោគជ័យ!`);
      }
    } catch (err: any) {
      showStatus("កំហុស៖ " + (err?.message || "Unknown error"), true);
    } finally {
      generateInFlightRef.current = false;
      setGenerateLoading(false);
      setGenerateStage("");
    }
  };

  // Live server search for old agents search (debounced)
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleLiveSearch = (q: string) => {
    setAgentSearchQuery(q);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      fetchSearchedAgentsPage(0, q, false);
    }, 250);
  };

  // Save Branch Admin
  const handleSaveBranch = async () => {
    if (!bCode || !bProvKh || !bDirLatin) {
      showStatus("សូមបំពេញព័ត៌មានចាំបាច់សម្រាប់សាខា", true);
      return;
    }
    const res = await fetch("/api/branches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: bCode,
        province_kh: bProvKh,
        director_kh: bDirKh,
        director_latin: bDirLatin,
        body_name_format: bFormat,
        next_seq: bSeq,
        address_en: bAddrEn,
        address_kh: bAddrKh,
        phone: bPhone,
      }),
    });
    if (res.ok) {
      const saved = await res.json();
      setBranches((prev) => [...prev.filter((b) => b.code !== saved.code), saved]);
      setBCode("");
      setBProvKh("");
      setBDirKh("");
      setBDirLatin("");
      setBAddrEn("");
      setBAddrKh("");
      setBPhone("");
      showStatus("បានរក្សាទុកព័ត៌មានសាខាដោយជោគជ័យ!");
    } else {
      const err = await res.json();
      showStatus(err.detail || "កំហុសក្នុងការរក្សាទុកសាខា", true);
    }
  };

  // Save Agent Direct
  const handleSaveAgentDirect = async () => {
    if (!agNameKh || !agIdNo || !agPhone) {
      showStatus("សូមបំពេញឈ្មោះ អត្តសញ្ញាណប័ណ្ណ និងទូរស័ព្ទ", true);
      return;
    }
    const res = await fetch("/api/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: agEditId,
        branch_code: agBranch,
        agent_code: agCode,
        name_kh: agNameKh,
        name_latin: agNameLatin,
        id_number: agIdNo,
        phone: agPhone,
        bank_name: agBankName,
        bank_account_name: agBankAccName || agNameLatin,
        bank_account_no: agBankNo,
        sign_date: agSignDate,
        address_full: agAddr,
      }),
    });
    if (res.ok) {
      const d = await res.json();
      const nextAgents = Array.isArray(d.agents) ? d.agents : [];
      setAgents(nextAgents);
      if (typeof d.total === "number") setAgentsTotal(d.total);
      if (typeof d.hasMore === "boolean") setAgentsHasMore(d.hasMore);
      setDbAgentSearch("");
      setAgEditId(null);
      setAgCode("");
      setAgNameKh("");
      setAgNameLatin("");
      setAgIdNo("");
      setAgPhone("");
      setAgBankName("eMoney");
      setAgBankAccName("");
      setAgBankNo("");
      setAgSignDate("");
      setAgAddr("");
      showStatus("បានរក្សាទុកភ្នាក់ងារដោយជោគជ័យ!");
    } else {
      const err = await res.json();
      showStatus(err.detail || "កំហុសក្នុងការរក្សាទុកភ្នាក់ងារ", true);
    }
  };

  const handleDeleteAgent = async (ag: Agent) => {
    if (!ag || !ag.id) return;
    const identifier = ag.name_kh || ag.name_latin || ag.agent_code || `#${ag.id}`;
    if (
      !window.confirm(
        `តើអ្នកពិតជាចង់លុបទិន្នន័យភ្នាក់ងារ «${identifier}» នេះមែនទេ?\n(Are you sure you want to delete this agent?)`
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`/api/agents?id=${ag.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        showStatus(data.detail || "មិនអាចលុបទិន្នន័យភ្នាក់ងារបានទេ", true);
        return;
      }
      setAgents((prev) => prev.filter((a) => a.id !== ag.id));
      setAgentsTotal((t) => Math.max(0, t - 1));
      setSearchedAgents((prev) => prev.filter((a) => a.id !== ag.id));
      setSearchedTotal((t) => Math.max(0, t - 1));
      if (agEditId === ag.id) {
        setAgEditId(null);
        setAgCode("");
        setAgNameKh("");
        setAgNameLatin("");
        setAgIdNo("");
        setAgPhone("");
        setAgBankName("eMoney");
        setAgBankAccName("");
        setAgBankNo("");
        setAgSignDate("");
        setAgAddr("");
      }
      showStatus(`បានលុបទិន្នន័យភ្នាក់ងារ «${identifier}» ដោយជោគជ័យ!`);
    } catch (err: any) {
      showStatus(err.message || "មិនអាចលុបទិន្នន័យភ្នាក់ងារបានទេ", true);
    }
  };

  const handleImportAgents = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/agents/import", { method: "POST", body: fd });
    if (res.ok) {
      const d = await res.json();
      const nextAgents = Array.isArray(d.agents) ? d.agents : [];
      setAgents(nextAgents);
      if (typeof d.total === "number") setAgentsTotal(d.total);
      if (typeof d.hasMore === "boolean") setAgentsHasMore(d.hasMore);
      setDbAgentSearch("");
      showStatus(`បាននាំចូលភ្នាក់ងារចំនួន ${d.imported} នាក់ដោយជោគជ័យ!`);
    } else {
      showStatus("កំហុសក្នុងការនាំចូល", true);
    }
  };

  const handleSaveSettings = async () => {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (res.ok) {
      showStatus("បានរក្សាទុកការកំណត់ទម្រង់លេខដោយជោគជ័យ!");
    }
  };

  const loadAuthUsers = async () => {
    try {
      const res = await fetch("/api/auth/users");
      if (res.ok) {
        const d = await res.json();
        setAuthUsers(d.users || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (currentUser && activeTab === "settings") {
      loadAuthUsers();
    }
  }, [currentUser, activeTab]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: loginUsername,
          password: loginPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.detail || "ឈ្មោះអ្នកប្រើប្រាស់ ឬ ពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។");
        return;
      }
      setCurrentUser(data.user);
      if (data.user?.branchCode) {
        setBranches((prev) => {
          const match = prev.filter((b) => b.code.toUpperCase() === data.user.branchCode.toUpperCase());
          return match.length > 0 ? match : prev;
        });
        setBranchCode(data.user.branchCode);
        setAgBranch(data.user.branchCode);
      }
      setLoginModalOpen(false);
      setLoginUsername("");
      setLoginPassword("");
      showStatus(`សូមស្វាគមន៍ ${data.user?.displayName || data.user?.username}! លោកអ្នកអាចប្រើមុខងារទាំងអស់បានហើយ។`);
      // Refresh protected history, agents & user list
      fetch("/api/contracts")
        .then((r) => (r.ok ? r.json() : []))
        .then((c) => {
          if (Array.isArray(c)) setRecentContracts(c);
        })
        .catch(() => {});
      fetch("/api/agents?paginated=1&offset=0&limit=100")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d && Array.isArray(d.agents)) {
            setAgents(d.agents);
            setAgentsTotal(typeof d.total === "number" ? d.total : d.agents.length);
            setAgentsHasMore(Boolean(d.hasMore));
            setSearchedAgents(d.agents);
            setSearchedTotal(typeof d.total === "number" ? d.total : d.agents.length);
            setSearchedHasMore(Boolean(d.hasMore));
          }
        })
        .catch(() => {});
      if (!data.user?.branchCode) {
        loadAuthUsers();
      }
    } catch (err: any) {
      setLoginError(err?.message || "មានបញ្ហាក្នុងការចូលប្រព័ន្ធ");
    } finally {
      setLoginLoading(false);
    }
  };

  useEffect(() => {
    if (!currentUser?.exp) return;
    const msUntilExpiry = currentUser.exp * 1000 - Date.now();
    const clearLocalSession = (message: string, callLogout: boolean) => {
      if (callLogout) {
        fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      }
      setCurrentUser(null);
      setAuthUsers([]);
      setRecentContracts([]);
      setAgents([]);
      setAgentsTotal(0);
      setAgentsHasMore(false);
      setSearchedAgents([]);
      setSearchedTotal(0);
      setSearchedHasMore(false);
      setActiveTab((prev) =>
        ["branches", "agents", "history", "settings", "security"].includes(prev)
          ? "home"
          : prev
      );
      showStatus(message, true);
    };

    const expireSession = () => {
      clearLocalSession(
        "សម័យចូលប្រព័ន្ធបានផុតកំណត់ សូមចូលប្រព័ន្ធម្តងទៀត។ (Session expired — please log in again.)",
        true
      );
    };

    if (msUntilExpiry <= 0) {
      expireSession();
      return;
    }

    let verifyInFlight = false;
    let lastVerifiedAt = 0;

    const verifyActiveSession = async (force = false) => {
      const now = Date.now();
      if (verifyInFlight) return;
      if (!force && now - lastVerifiedAt < 5_000) return;
      verifyInFlight = true;
      lastVerifiedAt = now;
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!data.user) {
          if (data.reason === "replaced") {
            clearLocalSession(
              "គណនីនេះត្រូវបានចូលប្រើប្រាស់ពីឧបករណ៍ផ្សេងទៀត។ សម័យរបស់អ្នកត្រូវបានបិទ។ (Signed in on another device — your session has ended.)",
              false
            );
          } else {
            clearLocalSession(
              "សម័យចូលប្រព័ន្ធបានផុតកំណត់ សូមចូលប្រព័ន្ធម្តងទៀត។ (Session expired — please log in again.)",
              false
            );
          }
        }
      } catch {
        // ignore transient network errors
      } finally {
        verifyInFlight = false;
      }
    };

    const timer = window.setTimeout(expireSession, msUntilExpiry);
    const pollInterval = window.setInterval(() => verifyActiveSession(true), 30_000);
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        verifyActiveSession(false);
      }
    };
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(pollInterval);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [currentUser?.exp]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setCurrentUser(null);
    setAuthUsers([]);
    setRecentContracts([]);
    setAgents([]);
    setAgentsTotal(0);
    setAgentsHasMore(false);
    setSearchedAgents([]);
    setSearchedTotal(0);
    setSearchedHasMore(false);
    fetch("/api/branches")
      .then((r) => (r.ok ? r.json() : []))
      .then((b) => {
        if (Array.isArray(b) && b.length > 0) setBranches(b);
      })
      .catch(() => {});
    if (["branches", "agents", "history", "settings", "security"].includes(activeTab)) {
      setActiveTab("home");
    }
    showStatus("លោកអ្នកបានចាកចេញពីគណនីរួចរាល់។");
  };

  const handleSaveAuthUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/auth/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: newUserUsername,
        displayName: newUserDisplayName || newUserUsername,
        password: newUserPassword,
        role: newUserRole,
        branchCode: newUserBranchCode || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showStatus(data.detail || "មិនអាចរក្សាទុកគណនីបានទេ", true);
      return;
    }
    setAuthUsers(data.users || []);
    setNewUserUsername("");
    setNewUserDisplayName("");
    setNewUserPassword("");
    setNewUserBranchCode("");
    showStatus("បានរក្សាទុកគណនីអ្នកប្រើប្រាស់ដោយជោគជ័យ!");
  };

  const handleDeleteAuthUser = async (username: string) => {
    const res = await fetch(`/api/auth/users?username=${encodeURIComponent(username)}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) {
      showStatus(data.detail || "មិនអាចលុបគណនីបានទេ", true);
      return;
    }
    setAuthUsers(data.users || []);
    showStatus(`បានលុបគណនី «${username}» រួចរាល់។`);
  };

  // Calculated equipment total
  const eqTotal =
    (Number.isFinite(fixedDeposit) ? Math.max(0, fixedDeposit) : 0) +
    (eqPrinter ? EQUIPMENT_PRICES.printer : 0) +
    (eqScale ? EQUIPMENT_PRICES.scale : 0) +
    (eqBasket ? EQUIPMENT_PRICES.basket : 0);

  // Current selected branch
  const currentBranch = branches.find((b) => b.code === branchCode);

  // Popup agent filter
  const activeBranch = branchCode.toUpperCase();
  const popupAgents = showAllPopupBranches
    ? agents
    : agents.filter((ag) => agentBranchCode(ag, branches) === activeBranch);
  const filteredPopupAgents = popupAgents.filter(
    (ag) =>
      (ag.agent_code || "").toLowerCase().includes(popupFilter.toLowerCase()) ||
      (ag.name_kh || "").toLowerCase().includes(popupFilter.toLowerCase()) ||
      (ag.name_latin || "").toLowerCase().includes(popupFilter.toLowerCase()) ||
      (ag.phone || "").toLowerCase().includes(popupFilter.toLowerCase())
  );

  return (
    <>
      <header>
        <div className="header-inner">
          <div>
            <h1 className="brand-title">ប្រព័ន្ធបំពេញកិច្ចសន្យាភ្នាក់ងារ មិត្តហ្វូន អ៊ិចប្រេស</h1>
            <div className="brand-sub">
              Metfone Express Agent Contract Filler
            </div>
          </div>
          <div className="nav-tabs" style={{ alignItems: "center" }}>
            <button
              className={`nav-btn ${activeTab === "home" ? "active" : ""}`}
              onClick={() => setActiveTab("home")}
            >
              ទំព័រដើម
            </button>
            {currentUser && (
              <>
                {currentUser.role === "admin" && !currentUser.branchCode && (
                  <button
                    className={`nav-btn ${activeTab === "branches" ? "active" : ""}`}
                    onClick={() => setActiveTab("branches")}
                  >
                    សាខា (Branches)
                  </button>
                )}
                <button
                  className={`nav-btn ${activeTab === "agents" ? "active" : ""}`}
                  onClick={() => setActiveTab("agents")}
                >
                  ទិន្នន័យភ្នាក់ងារ
                </button>
                <button
                  className={`nav-btn ${activeTab === "history" ? "active" : ""}`}
                  onClick={() => {
                    setActiveTab("history");
                    refreshContractsHistory();
                  }}
                >
                  ប្រវត្តិកិច្ចសន្យា
                </button>
                {currentUser.role === "admin" && !currentUser.branchCode && (
                  <button
                    className={`nav-btn ${activeTab === "settings" ? "active" : ""}`}
                    onClick={() => setActiveTab("settings")}
                  >
                    ការកំណត់ &amp; Tags
                  </button>
                )}
                {currentUser.role === "admin" && !currentUser.branchCode && (
                  <button
                    className={`nav-btn ${activeTab === "security" ? "active" : ""}`}
                    onClick={() => setActiveTab("security")}
                  >
                    សុវត្ថិភាព (Security)
                  </button>
                )}
              </>
            )}
            <div className="header-user-actions" style={{ marginLeft: 8, display: "flex", alignItems: "center", gap: 8 }}>
              {currentUser ? (
                <>
                  <span className="badge badge-new" style={{ padding: "5px 10px" }}>
                    {currentUser.displayName || currentUser.username}
                    {currentUser.branchCode ? ` (${currentUser.branchCode})` : ""}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleLogout}
                  >
                    ចាកចេញ (Logout)
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setLoginError(null);
                    setLoginModalOpen(true);
                  }}
                >
                  ចូលគណនី (Login)
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className="container">
        {statusMsg && (
          <div className={`alert ${statusMsg.isError ? "alert-error" : "alert-success"}`}>
            {statusMsg.text}
          </div>
        )}

        {/* 1. HOME SCREEN */}
        {activeTab === "home" && (
          <div className="card home-hero">
            <h2>សូមជ្រើសរើសប្រភេទកិច្ចសន្យាភ្នាក់ងារ</h2>
            <p style={{ color: "var(--muted)", maxWidth: 640, margin: "0 auto" }}>
              បង្កើតកិច្ចសន្យាភ្នាក់ងារថ្មី ឬ ស្វែងរកទិន្នន័យភ្នាក់ងារចាស់ដើម្បីបោះពុម្ភកិច្ចសន្យាឡើងវិញ ជាទម្រង់ Word (.docx) និង PDF ដោយស្វ័យប្រវត្តិ។
            </p>
            <div className="home-actions" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <button type="button" className="big-flow-btn" onClick={() => openContractFlow("NEW")}>
                <span className="kh-label">បង្កើតកិច្ចសន្យាភ្នាក់ងារថ្មី</span>
                <span className="en-label">New Agent Contract</span>
              </button>

              <button type="button" className="big-flow-btn old-flow" onClick={() => openContractFlow("OLD")}>
                <span className="kh-label">បោះពុម្ភកិច្ចសន្យាភ្នាក់ងារចាស់</span>
                <span className="en-label">Old Agent Contract</span>
              </button>

              <button type="button" className="big-flow-btn withdraw-flow" onClick={() => setActiveTab("withdraw")}>
                <span className="kh-label">ដកហូតសម្ភារៈ</span>
                <span className="en-label">Withdraw Equipment</span>
              </button>
            </div>
          </div>
        )}

        {/* 1.5 TERMINATION SCREEN */}
        {activeTab === "termination" && (
          <TerminationForm
            branches={branches}
            agents={agents}
            contracts={recentContracts}
            today={today}
            currentUser={currentUser}
            onBack={() => setActiveTab("home")}
          />
        )}

        {/* 1.6 WITHDRAW EQUIPMENT SCREEN */}
        {activeTab === "withdraw" && (
          <WithdrawEquipmentForm
            branches={branches}
            agents={agents}
            contracts={recentContracts}
            today={today}
            currentUser={currentUser}
            onBack={() => setActiveTab("home")}
          />
        )}

        {/* 2. CONTRACT FORM */}
        {activeTab === "form" && (
          <div>
            {flowMode === "OLD" && currentUser && (
              <div className="card" style={{ borderLeft: "4px solid var(--primary)", marginBottom: 20 }}>
                <div className="section-title">
                  <span>ស្វែងរកទិន្នន័យភ្នាក់ងារចាស់ (Search Existing Agent Database)</span>
                  <span className={`badge ${templateType === "OLD" ? "badge-old" : "badge-new"}`}>
                    {templateType === "OLD" ? "ទម្រង់ចាស់ (Old Template)" : "ទម្រង់ថ្មី (New Template)"}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
                  <input
                    type="text"
                    value={agentSearchQuery}
                    placeholder="វាយបញ្ចូល កូដភ្នាក់ងារ (Agent Code), ឈ្មោះខ្មែរ, ឈ្មោះឡាតាំង, លេខទូរស័ព្ទ..."
                    onChange={(e) => handleLiveSearch(e.target.value)}
                  />
                </div>
                <div
                  style={{ maxHeight: 220, overflowY: "auto", overflowX: "auto", WebkitOverflowScrolling: "touch", border: "1px solid #e2e8f0", borderRadius: 8 }}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    if (
                      searchedHasMore &&
                      !searchedLoading &&
                      el.scrollTop + el.clientHeight >= el.scrollHeight - 100
                    ) {
                      fetchSearchedAgentsPage(searchedAgents.length, agentSearchQuery, true);
                    }
                  }}
                >
                  <table>
                    <thead style={{ position: "sticky", top: 0, zIndex: 1, background: "#f8fafc" }}>
                      <tr>
                        <th>កូដភ្នាក់ងារ</th>
                        <th>ឈ្មោះខ្មែរ</th>
                        <th>ឈ្មោះឡាតាំង</th>
                        <th>អត្តសញ្ញាណប័ណ្ណ</th>
                        <th>ទូរស័ព្ទ</th>
                        <th>ខេត្ត/អាសយដ្ឋាន</th>
                        <th>សកម្មភាព</th>
                      </tr>
                    </thead>
                    <tbody>
                      {searchedAgents.length === 0 && !searchedLoading ? (
                        <tr>
                          <td colSpan={7} style={{ textAlign: "center", color: "var(--muted)" }}>
                            រកមិនឃើញភ្នាក់ងារទេ
                          </td>
                        </tr>
                      ) : (
                        <>
                          {searchedAgents.map((ag) => (
                            <tr key={ag.id}>
                              <td>
                                <span className="badge badge-old">{ag.agent_code || "-"}</span>
                              </td>
                              <td>
                                <strong>{ag.name_kh}</strong>
                              </td>
                              <td>{ag.name_latin}</td>
                              <td>{ag.id_number}</td>
                              <td>{ag.phone}</td>
                              <td>{ag.address_full}</td>
                              <td className="nowrap">
                                <div style={{ display: "flex", gap: 6 }}>
                                  <button
                                    className="btn btn-docx btn-sm"
                                    onClick={() => fillFormFromAgent(ag, true)}
                                  >
                                    ជ្រើសរើស
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    style={{ color: "#ef4444", borderColor: "#fca5a5" }}
                                    onClick={() => handleDeleteAgent(ag)}
                                  >
                                    លុប
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                          {(searchedLoading || searchedHasMore) && (
                            <tr>
                              <td colSpan={7} style={{ textAlign: "center", color: "var(--muted)", padding: "10px" }}>
                                {searchedLoading
                                  ? "កំពុងផ្ទុកទិន្នន័យបន្ថែម... (Loading...)"
                                  : `អូសចុះក្រោមដើម្បីផ្ទុកបន្ថែម (${searchedAgents.length} / ${searchedTotal})`}
                              </td>
                            </tr>
                          )}
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Header matching Image 1: Agent Contract Generator មុខងារបង្កើតកិច្ចសន្យាជាមួយភ្នាក់ងារ */}
            <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginBottom: 20 }}>
              <h2 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: "#1e293b", letterSpacing: "-0.02em" }}>
                Agent Contract Generator
              </h2>
              <span style={{ fontSize: 16, color: "#64748b", fontWeight: 500 }}>
                មុខងារបង្កើតកិច្ចសន្យាជាមួយភ្នាក់ងារ
              </span>
            </div>

            {/* Section 1: Contract */}
            <div className="mini-card">
              <div className="mini-card-title">
                <span>Contract</span>
                {flowMode === "OLD" && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: "0.82rem", fontWeight: 500, color: "#64748b" }}>
                      ទម្រង់កិច្ចសន្យា (Template):
                    </span>
                    <div
                      style={{
                        display: "inline-flex",
                        borderRadius: 8,
                        border: "1px solid var(--border)",
                        overflow: "hidden",
                        background: "#f8fafc",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => switchTemplateType("OLD")}
                        style={{
                          padding: "4px 12px",
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          border: "none",
                          cursor: "pointer",
                          background: templateType === "OLD" ? "var(--primary-gradient)" : "transparent",
                          color: templateType === "OLD" ? "#ffffff" : "#475569",
                        }}
                      >
                        Old (ចាស់)
                      </button>
                      <button
                        type="button"
                        onClick={() => switchTemplateType("NEW")}
                        style={{
                          padding: "4px 12px",
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          border: "none",
                          cursor: "pointer",
                          background: templateType === "NEW" ? "var(--primary-gradient)" : "transparent",
                          color: templateType === "NEW" ? "#ffffff" : "#475569",
                        }}
                      >
                        New (ថ្មី)
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div className="mini-card-body">
                <div className="grid-2">
                  <div className="form-group">
                    <label>Contract number</label>
                    <input
                      type="text"
                      value={contractNo}
                      onChange={(e) => onContractNoChange(e.target.value)}
                      placeholder="ឧ. PURA019"
                      style={{ textTransform: "uppercase" }}
                    />
                  </div>
                  <div className="form-group">
                    <label>Signing / effective date</label>
                    <input
                      type="text"
                      value={contractDate}
                      onChange={(e) => setContractDate(e.target.value)}
                      placeholder="DD/MM/YYYY ឬ YYYY-MM-DD"
                    />
                  </div>
                </div>
                <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, fontSize: "0.85rem", color: "#64748b" }}>
                  <div>
                    <strong>Branch:</strong> {currentBranch ? (KHMER_TO_ENGLISH_PROVINCE[currentBranch.province_kh] || currentBranch.code) : branchCode} / {currentBranch?.province_kh || ""} — <strong>{signerType === "VICE_DIRECTOR" ? "Vice General Director (អគ្គនាយករង):" : "Branch Director (នាយកសាខា):"}</strong>{" "}
                    {signerType === "VICE_DIRECTOR"
                      ? viceDirectorName || "Nguyen Hoang Trung"
                      : currentBranch
                        ? directorBodyName(currentBranch)
                        : "-"}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span>អ្នកចុះហត្ថលេខា៖</span>
                      <div
                        style={{
                          display: "inline-flex",
                          borderRadius: 8,
                          overflow: "hidden",
                          border: "1px solid var(--border)",
                          background: "#f8fafc",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setSignerType("BRANCH_DIRECTOR")}
                          style={{
                            padding: "4px 10px",
                            fontSize: "0.78rem",
                            fontWeight: 600,
                            border: "none",
                            cursor: "pointer",
                            background: signerType === "BRANCH_DIRECTOR" ? "var(--primary-gradient)" : "transparent",
                            color: signerType === "BRANCH_DIRECTOR" ? "#ffffff" : "#475569",
                          }}
                        >
                          Branch Director
                        </button>
                        <button
                          type="button"
                          onClick={() => setSignerType("VICE_DIRECTOR")}
                          style={{
                            padding: "4px 10px",
                            fontSize: "0.78rem",
                            fontWeight: 600,
                            border: "none",
                            cursor: "pointer",
                            background: signerType === "VICE_DIRECTOR" ? "var(--primary-gradient)" : "transparent",
                            color: signerType === "VICE_DIRECTOR" ? "#ffffff" : "#475569",
                          }}
                        >
                          Vice General Director (អគ្គនាយករង)
                        </button>
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span>ជ្រើសរើសសាខា៖</span>
                      <select
                        value={branchCode}
                        onChange={(e) => onBranchChange(e.target.value)}
                        style={{ padding: "4px 8px", fontSize: "0.82rem", width: "auto" }}
                        disabled={Boolean(currentUser?.branchCode)}
                      >
                        {branches.map((b) => (
                          <option key={b.code} value={b.code}>
                            {b.code} — {b.province_kh}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
                {signerType === "VICE_DIRECTOR" && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "#fff7ed",
                      border: "1px solid #fed7aa",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <label style={{ margin: 0, fontSize: "0.82rem", fontWeight: 600, color: "#9a3412", whiteSpace: "nowrap" }}>
                      ឈ្មោះ Vice General Director (អគ្គនាយករង):
                    </label>
                    <input
                      type="text"
                      value={viceDirectorName}
                      onChange={(e) => setViceDirectorName(e.target.value)}
                      placeholder="Nguyen Hoang Trung"
                      style={{ flex: 1, minWidth: 220, padding: "5px 10px", fontSize: "0.85rem" }}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Section 2: ព័ត៌មានសម្គាល់ភ្នាក់ងារ (ភាគី ខ) */}
            <div className="mini-card">
              <div className="mini-card-title">ព័ត៌មានសម្គាល់ភ្នាក់ងារ (ភាគី ខ)</div>
              <div className="mini-card-body">
                <div style={{ display: "grid", gridTemplateColumns: "110px 1fr 1fr", gap: 14 }}>
                  <div className="form-group">
                    <label>ងារ</label>
                    <select value={agentTitle} onChange={(e) => setAgentTitle(e.target.value)}>
                      <option value="លោក">លោក</option>
                      <option value="លោកស្រី">លោកស្រី</option>
                      <option value="អ្នកនាង">អ្នកនាង</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>ឈ្មោះជាអក្សរខ្មែរ <span className="req">*</span></label>
                    <input
                      type="text"
                      value={nameKh}
                      placeholder="ឧ. ប៉ា ចំរើន"
                      onChange={(e) => onKhmerNameChange(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label>ឈ្មោះជាអក្សរឡាតាំង <span className="req">*</span></label>
                    <input
                      type="text"
                      value={nameLatin}
                      placeholder="ឧ. Pa Chamroun"
                      onChange={(e) => {
                        latinManuallyEdited.current = true;
                        setNameLatin(e.target.value);
                      }}
                    />
                  </div>
                </div>
                <div className="grid-2" style={{ marginTop: 14 }}>
                  <div className="form-group">
                    <label>លេខអត្តសញ្ញាណប័ណ្ណ <span className="req">*</span></label>
                    <input
                      type="text"
                      inputMode="text"
                      value={idNumber}
                      placeholder="ឧ. 230067812 ឬ 110512075(01)"
                      onChange={(e) => setIdNumber(e.target.value.replace(/[^0-9() ]/g, ""))}
                    />
                  </div>
                  <div className="form-group">
                    <label>លេខទូរស័ព្ទ <span className="req">*</span></label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={phone}
                      placeholder="ឧ. 060363691"
                      onChange={(e) => setPhone(e.target.value.replace(/[^0-9]/g, ""))}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: អាសយដ្ឋានទីលំនៅ */}
            <div className="mini-card">
              <div className="mini-card-title">អាសយដ្ឋានទីលំនៅ</div>
              <div className="mini-card-body">
                <AddressCascadePicker
                  province={province}
                  district={district}
                  commune={commune}
                  village={village}
                  houseNo={houseNo}
                  street={street}
                  onSelectProvince={handleProvinceSelect}
                  onSelectDistrict={handleDistrictSelect}
                  onSelectCommune={handleCommuneSelect}
                  onSelectVillage={handleVillageSelect}
                  onHouseNoChange={(val) => handleAddressPartChange("houseNo", val)}
                  onStreetChange={(val) => handleAddressPartChange("street", val)}
                />
              </div>
            </div>

            {/* Section 4: អាសយដ្ឋានទីតាំងភ្នាក់ងារ */}
            <div className="mini-card">
              <div className="mini-card-title">អាសយដ្ឋានទីតាំងភ្នាក់ងារ</div>
              <div className="mini-card-body">
                <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", marginBottom: 12 }}>
                  <input
                    type="checkbox"
                    checked={locationMatchesResidence}
                    onChange={(e) => {
                      setLocationMatchesResidence(e.target.checked);
                      if (e.target.checked) {
                        addressManuallyEdited.current = false;
                        syncAddressFull();
                      }
                    }}
                    style={{ width: 17, height: 17, cursor: "pointer" }}
                  />
                  <span style={{ fontSize: "0.92rem", fontWeight: 500, color: "#1e293b" }}>
                    អាសយដ្ឋានទីតាំងភ្នាក់ងារ គឺជាអាសយដ្ឋានទីលំនៅផ្ទាល់
                  </span>
                </label>
                <div className="form-group">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <label style={{ margin: 0 }}>
                      អាសយដ្ឋានពេញលេញក្នុងកិច្ចសន្យា (អាចកែសម្រួលផ្ទាល់បាន) <span className="req">*</span>
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ padding: "3px 10px", fontSize: "0.8rem", cursor: "pointer" }}
                      onClick={() => syncAddressFull()}
                      title="បំពេញអាសយដ្ឋានពេញលេញឡើងវិញពីប្រអប់ទាំង ៦ ខាងលើ"
                    >
                      បំពេញស្វ័យប្រវត្តិ (Auto-fill)
                    </button>
                  </div>
                  <input
                    type="text"
                    value={addressFull}
                    placeholder="ផ្លូវ... ភូមិ... ឃុំ... ស្រុក... ខេត្ត..."
                    onChange={(e) => {
                      addressManuallyEdited.current = true;
                      setAddressFull(e.target.value);
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Section 5: Bank */}
            <div className="mini-card">
              <div className="mini-card-title">Bank</div>
              <div className="mini-card-body">
                <div className="grid-3">
                  <div className="form-group">
                    <label>ព័ត៌មានធនាគារ (គប្បីប្រើ eMoney)</label>
                    <input
                      type="text"
                      value={bankName}
                      placeholder="eMoney / អ៊ីម៉ាន់នី"
                      onChange={(e) => setBankName(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label>លេខកុង</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={bankAccountNo}
                      placeholder="ឧ. 0889158332"
                      onChange={(e) => setBankAccountNo(e.target.value.replace(/[^0-9]/g, ""))}
                    />
                  </div>
                  <div className="form-group">
                    <label>ឈ្មោះម្ចាស់កុង</label>
                    <input
                      type="text"
                      value={bankAccountName}
                      placeholder="ឧ. Pa Chamroun"
                      onChange={(e) => {
                        bankAccountManuallyEdited.current = true;
                        setBankAccountName(e.target.value);
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Section 6 (Optional): Company Information for Old Template */}
            {templateType === "OLD" && (
              <div className="mini-card">
                <div className="mini-card-title">ព័ត៌មានក្រុមហ៊ុន (Company Information - ភាគី ខ)</div>
                <div className="mini-card-body">
                  <div className="grid-3">
                    <div className="form-group">
                      <label>ឈ្មោះក្រុមហ៊ុន</label>
                      <input
                        type="text"
                        value={companyName}
                        placeholder="ទុកទទេ = ........................"
                        onChange={(e) => setCompanyName(e.target.value)}
                      />
                    </div>
                    <div className="form-group">
                      <label>បង្កើតក្រោមច្បាប់នៃ</label>
                      <input
                        type="text"
                        value={companyLaw}
                        placeholder="ទុកទទេ = ........................"
                        onChange={(e) => setCompanyLaw(e.target.value)}
                      />
                    </div>
                    <div className="form-group">
                      <label>លេខចុះបញ្ជីពាណិជ្ជកម្ម</label>
                      <input
                        type="text"
                        value={companyRegNo}
                        placeholder="ទុកទទេ = ........................"
                        onChange={(e) => setCompanyRegNo(e.target.value)}
                      />
                    </div>
                    <div className="form-group">
                      <label>ចុះថ្ងៃទី (ក្រសួងពាណិជ្ជកម្ម)</label>
                      <input
                        type="text"
                        value={companyRegDate}
                        placeholder="ទុកទទេ = ........................"
                        onChange={(e) => setCompanyRegDate(e.target.value)}
                      />
                    </div>
                    <div className="form-group">
                      <label>លេខពន្ធដារ</label>
                      <input
                        type="text"
                        value={companyTaxNo}
                        placeholder="ទុកទទេ = ........................"
                        onChange={(e) => setCompanyTaxNo(e.target.value)}
                      />
                    </div>
                    <div className="form-group">
                      <label>អាសយដ្ឋានចុះបញ្ជីក្រុមហ៊ុន</label>
                      <input
                        type="text"
                        value={companyAddress}
                        placeholder="ទុកទទេ = ........................"
                        onChange={(e) => setCompanyAddress(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Section 7: សម្ភារៈផ្តល់ និងប្រាក់កក់ */}
            <div className="mini-card">
              <div className="mini-card-title">សម្ភារៈផ្តល់ និងប្រាក់កក់</div>
              <div className="mini-card-body">
                <div
                  className="eq-box"
                  style={{
                    background: "#f8fafc",
                    border: "1px solid var(--border)",
                    cursor: "default",
                    marginBottom: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, color: "#0f172a" }}>
                      ប្រាក់កក់ថេរសម្រាប់ការធានា (ប្រការ ៣.៧)
                    </div>
                    <div className="hint" style={{ marginTop: 2 }}>
                      លំនាំដើម USD 50 ($50) — អាចកែសម្រួលចំនួនទឹកប្រាក់បាន និងបូកបញ្ចូលក្នុងសរុប
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontWeight: 700, color: "#475569" }}>$</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={fixedDeposit}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setFixedDeposit(Number.isNaN(val) ? 0 : Math.max(0, val));
                      }}
                      style={{
                        width: 96,
                        textAlign: "right",
                        fontWeight: 700,
                        padding: "6px 10px",
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <label className={`eq-box ${eqPrinter ? "checked" : ""}`}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <input
                        type="checkbox"
                        checked={eqPrinter}
                        disabled={templateType === "OLD"}
                        onChange={(e) => setEqPrinter(e.target.checked)}
                      />
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          Xprinter XP-DT427B thermal printer (WiFi)
                        </div>
                      </div>
                    </div>
                    <span className="price-badge">$150</span>
                  </label>

                  <label className={`eq-box ${eqScale ? "checked" : ""}`}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <input
                        type="checkbox"
                        checked={eqScale}
                        onChange={(e) => setEqScale(e.target.checked)}
                      />
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          30 kg mechanical scale
                        </div>
                      </div>
                    </div>
                    <span className="price-badge">$65</span>
                  </label>

                  <label className={`eq-box ${eqBasket ? "checked" : ""}`}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <input
                        type="checkbox"
                        checked={eqBasket}
                        onChange={(e) => setEqBasket(e.target.checked)}
                      />
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          Delivery plastic basket (780*500*430)
                        </div>
                      </div>
                    </div>
                    <span className="price-badge">$35</span>
                  </label>
                </div>

                {/* Total Bar */}
                <div className="total-bar" style={{ marginTop: 16 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.95rem" }}>
                      ចំនួនទឹកប្រាក់សរុប (US$)
                    </div>
                  </div>
                  <div className="amount">${eqTotal}</div>
                </div>

                {/* New Agent Contract: 2 Image Upload Fields (ID Card & Emoney Account) -> PDF in ZIP */}
                {flowMode === "NEW" && (
                  <div
                    style={{
                      marginTop: 18,
                      padding: "14px 16px",
                      borderRadius: 10,
                      background: "#f8fafc",
                      border: "1px solid #cbd5e1",
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: "0.9rem",
                        color: "var(--text)",
                        marginBottom: 4,
                      }}
                    >
                      ឯកសារភ្ជាប់រូបភាព (Attachments → Auto PDF in ZIP)
                    </div>
                    <div style={{ fontSize: "0.78rem", color: "var(--muted)", marginBottom: 12 }}>
                      Upload ID Card (Front &amp; Back) and Transaction Emoney images — they will be
                      converted to PDF and bundled in the ZIP along with the Contract &amp; Deposit
                      Receipt.
                    </div>
                    <div className="grid-2" style={{ gap: 12 }}>
                      {/* Field 1: ID card (Front & Back) */}
                      <div
                        style={{
                          background: "#ffffff",
                          border: "1px dashed #94a3b8",
                          borderRadius: 8,
                          padding: 12,
                          display: "flex",
                          flexDirection: "column",
                          gap: 10,
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: "0.86rem", color: "var(--text)" }}>
                          ID card (អត្តសញ្ញាណប័ណ្ណ)
                        </div>

                        {/* Front */}
                        <div
                          style={{
                            padding: 8,
                            borderRadius: 6,
                            background: "#f8fafc",
                            border: "1px solid #e2e8f0",
                          }}
                        >
                          <label
                            style={{
                              display: "block",
                              fontWeight: 600,
                              fontSize: "0.78rem",
                              marginBottom: 4,
                              color: "#334155",
                            }}
                          >
                            Front (ផ្នែកខាងមុខ)
                          </label>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              try {
                                const photo = await readCompressedPhoto(file);
                                setIdCardFrontPhoto(photo);
                              } catch {
                                showStatus("មិនអាចអានរូបភាព ID card (Front) បានទេ", true);
                              }
                              e.target.value = "";
                            }}
                            style={{ fontSize: "0.78rem", width: "100%" }}
                          />
                          {idCardFrontPhoto && (
                            <div style={{ marginTop: 6 }}>
                              <img
                                src={idCardFrontPhoto.dataUrl}
                                alt="ID card front preview"
                                style={{
                                  width: "100%",
                                  maxHeight: 110,
                                  objectFit: "contain",
                                  borderRadius: 6,
                                  border: "1px solid #e2e8f0",
                                  background: "#ffffff",
                                }}
                              />
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  marginTop: 4,
                                  gap: 6,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: "0.72rem",
                                    color: "#475569",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {idCardFrontPhoto.name}
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  style={{ fontSize: "0.7rem", padding: "2px 7px" }}
                                  onClick={() => setIdCardFrontPhoto(null)}
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Back */}
                        <div
                          style={{
                            padding: 8,
                            borderRadius: 6,
                            background: "#f8fafc",
                            border: "1px solid #e2e8f0",
                          }}
                        >
                          <label
                            style={{
                              display: "block",
                              fontWeight: 600,
                              fontSize: "0.78rem",
                              marginBottom: 4,
                              color: "#334155",
                            }}
                          >
                            Back (ផ្នែកខាងក្រោយ)
                          </label>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              try {
                                const photo = await readCompressedPhoto(file);
                                setIdCardBackPhoto(photo);
                              } catch {
                                showStatus("មិនអាចអានរូបភាព ID card (Back) បានទេ", true);
                              }
                              e.target.value = "";
                            }}
                            style={{ fontSize: "0.78rem", width: "100%" }}
                          />
                          {idCardBackPhoto && (
                            <div style={{ marginTop: 6 }}>
                              <img
                                src={idCardBackPhoto.dataUrl}
                                alt="ID card back preview"
                                style={{
                                  width: "100%",
                                  maxHeight: 110,
                                  objectFit: "contain",
                                  borderRadius: 6,
                                  border: "1px solid #e2e8f0",
                                  background: "#ffffff",
                                }}
                              />
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  marginTop: 4,
                                  gap: 6,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: "0.72rem",
                                    color: "#475569",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {idCardBackPhoto.name}
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  style={{ fontSize: "0.7rem", padding: "2px 7px" }}
                                  onClick={() => setIdCardBackPhoto(null)}
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Field 2: Transaction Emoney */}
                      <div
                        style={{
                          background: "#ffffff",
                          border: "1px dashed #94a3b8",
                          borderRadius: 8,
                          padding: 12,
                        }}
                      >
                        <label
                          style={{
                            display: "block",
                            fontWeight: 700,
                            fontSize: "0.86rem",
                            marginBottom: 8,
                            color: "var(--text)",
                          }}
                        >
                          Transaction Emoney
                        </label>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            try {
                              const photo = await readCompressedPhoto(file);
                              setEmoneyPhoto(photo);
                            } catch {
                              showStatus("មិនអាចអានរូបភាព Transaction Emoney បានទេ", true);
                            }
                            e.target.value = "";
                          }}
                          style={{ fontSize: "0.8rem", width: "100%" }}
                        />
                        {emoneyPhoto && (
                          <div style={{ marginTop: 8 }}>
                            <img
                              src={emoneyPhoto.dataUrl}
                              alt="Transaction Emoney preview"
                              style={{
                                width: "100%",
                                maxHeight: 150,
                                objectFit: "contain",
                                borderRadius: 6,
                                border: "1px solid #e2e8f0",
                                background: "#f8fafc",
                              }}
                            />
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginTop: 6,
                                gap: 6,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: "0.74rem",
                                  color: "#475569",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {emoneyPhoto.name}
                              </span>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ fontSize: "0.72rem", padding: "2px 8px" }}
                                onClick={() => setEmoneyPhoto(null)}
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div style={{ marginTop: 20, display: "flex", flexDirection: "column", gap: 12 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{
                      padding: "13px 20px",
                      fontSize: "1rem",
                      fontWeight: 600,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 10,
                    }}
                    disabled={generateLoading}
                    onClick={() => handleGenerate("both")}
                  >
                    {generateLoading
                      ? generateStage || "កំពុងបង្កើតកិច្ចសន្យា..."
                      : "ទាញយកកិច្ចសន្យាទាំង(Download docx)"}
                  </button>

                  <div className="btn-row" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      className="btn btn-preview"
                      disabled={previewLoading}
                      onClick={handlePreview}
                    >
                      {previewLoading ? "កំពុងរៀបចំ..." : "មើលឡើងវិញ (Preview)"}
                    </button>
                  </div>

                  {generatedFiles && (
                    <div
                      style={{
                        marginTop: 8,
                        padding: "12px 16px",
                        borderRadius: 10,
                        background: "#f0fdf4",
                        border: "1px solid #bbf7d0",
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <span style={{ fontSize: "0.88rem", fontWeight: 600, color: "#166534" }}>
                        ឯកសារកិច្ចសន្យារួចរាល់ (Ready to Download):
                      </span>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {generatedFiles.zipUrl && (
                          <a
                            href={generatedFiles.zipUrl}
                            download={generatedFiles.zipName}
                            className="btn btn-primary btn-sm"
                          >
                            All Files (.zip)
                          </a>
                        )}
                        {generatedFiles.depositReceiptUrl && (
                          <a
                            href={generatedFiles.depositReceiptUrl}
                            download={generatedFiles.depositReceiptName}
                            className="btn btn-secondary btn-sm"
                          >
                            Deposit Receipt (.pdf)
                          </a>
                        )}
                        {generatedFiles.idCardPdfUrl && (
                          <a
                            href={generatedFiles.idCardPdfUrl}
                            download={generatedFiles.idCardPdfName}
                            className="btn btn-secondary btn-sm"
                          >
                            ID card (.pdf)
                          </a>
                        )}
                        {generatedFiles.emoneyPdfUrl && (
                          <a
                            href={generatedFiles.emoneyPdfUrl}
                            download={generatedFiles.emoneyPdfName}
                            className="btn btn-secondary btn-sm"
                          >
                            Transaction Emoney (.pdf)
                          </a>
                        )}
                        {pdfZip && (
                          <a
                            href={pdfZip.url}
                            download={pdfZip.name}
                            className="btn btn-pdf btn-sm"
                          >
                            PDF ទាំង ២ (.zip)
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Preview Output Panel */}
            {previewData && (
              <div className="card" style={{ marginTop: 20 }}>
                <div className="section-title">
                  <span>មើលឡើងវិញនូវកិច្ចសន្យាដែលបានបំពេញ (Preview)</span>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{
                        background: previewTab === "kh" ? "#E2424A" : "#FFFFFF",
                        color: previewTab === "kh" ? "#FFFFFF" : "#E2424A",
                        border: "1px solid #E2424A",
                        fontWeight: 600,
                      }}
                      onClick={() => setPreviewTab("kh")}
                    >
                      ទម្រង់ខ្មែរ (Khmer)
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{
                        background: previewTab === "en" ? "#E2424A" : "#FFFFFF",
                        color: previewTab === "en" ? "#FFFFFF" : "#E2424A",
                        border: "1px solid #E2424A",
                        fontWeight: 600,
                      }}
                      onClick={() => setPreviewTab("en")}
                    >
                      English Version
                    </button>
                    {previewData.preview_docx_base64_kh && (
                      <a
                        href={previewData.preview_docx_base64_kh}
                        download={`PREVIEW_${contractNo}_KH.docx`}
                        className="btn btn-docx btn-sm"
                      >
                        Word ខ្មែរ (.docx)
                      </a>
                    )}
                    {previewData.preview_docx_base64_en && (
                      <a
                        href={previewData.preview_docx_base64_en}
                        download={`PREVIEW_${contractNo}_EN.docx`}
                        className="btn btn-docx btn-sm"
                      >
                        Word EN (.docx)
                      </a>
                    )}
                  </div>
                </div>
                {(() => {
                  const ctx = previewTab === "en" ? (previewData.context_en || previewData.context) : (previewData.context_kh || previewData.context);
                  const isEn = previewTab === "en";
                  return (
                    <div
                      style={{
                        background: "#F3E8D2",
                        border: "1px solid #e5d8be",
                        borderRadius: 8,
                        padding: 16,
                        fontSize: "0.92rem",
                      }}
                    >
                      <div className="grid-2">
                        <div>
                          <strong>{isEn ? "Contract No.:" : "លេខកិច្ចសន្យា៖"}</strong> {ctx.contract_no}
                          <br />
                          <strong>{isEn ? "Effective Date:" : "កាលបរិច្ឆេទ៖"}</strong>{" "}
                          {isEn
                            ? `${ctx.day}/${ctx.month}/${ctx.year}`
                            : `ថ្ងៃទី ${ctx.day} ខែ ${ctx.month} ឆ្នាំ ${ctx.year}`}
                          <br />
                          <strong>{isEn ? "Party A (Branch):" : "ភាគី ក (ក្នុងតួកិច្ចសន្យា)៖"}</strong>{" "}
                          {isEn
                            ? `Represented by ${ctx.director_latin}, ${ctx.director_title_en || "Branch Director"}${ctx.branch_province_en ? ` of ${ctx.branch_province_en}` : ""}`
                            : `តំណាងដោយលោក ${ctx.director_body_name} ${ctx.director_title_kh || "នាយកសាខា"}${ctx.branch_province_kh ? ` ${ctx.branch_province_kh}` : ""}`}
                          <br />
                          <strong>{isEn ? "Party A Signature:" : "ហត្ថលេខាភាគី ក (២ កន្លែង)៖"}</strong> {ctx.director_latin}
                          <br />
                          <strong>{isEn ? "Deposit Total (Annex 1):" : "ប្រាក់កក់ឧបករណ៍សរុប (ឧបសម្ព័ន្ធ ០១)៖"}</strong>{" "}
                          <span style={{ fontWeight: 700, color: "#E2424A" }}>{ctx.eq_deposit_sum}</span>
                        </div>
                        <div>
                          <strong>{isEn ? "Party B Name:" : "ភាគី ខ (ឈ្មោះ)៖"}</strong>{" "}
                          {isEn
                            ? `${ctx.agent_title_en ? `${ctx.agent_title_en} ` : ""}${ctx.agent_name_latin || ctx.agent_name_kh}`
                            : `${ctx.agent_title_kh ? `${ctx.agent_title_kh} ` : ""}${ctx.agent_name_kh} (${ctx.agent_name_latin})`}
                          <br />
                          <strong>{isEn ? "ID / Phone:" : "អត្តសញ្ញាណប័ណ្ណ / ទូរស័ព្ទ៖"}</strong> {ctx.id_number} / {ctx.phone}
                          <br />
                          <strong>{isEn ? "Address:" : "អាសយដ្ឋាន (ទាំង ២ កន្លែង)៖"}</strong> {ctx.address}
                          <br />
                          <strong>{isEn ? "Bank Account:" : "គណនីធនាគារ៖"}</strong> {ctx.bank_account_name} — {ctx.bank_account_no} ({ctx.bank_name})
                          <br />
                          <strong>{isEn ? "Equipment:" : "ឧបករណ៍ឧបសម្ព័ន្ធ ០១៖"}</strong>{" "}
                          {isEn ? "Printer" : "ម៉ាស៊ីនព្រីន"} [{ctx.eq_printer}] | {isEn ? "Scale" : "ជញ្ជីង"} [{ctx.eq_scale}] | {isEn ? "Basket" : "កញ្ច្រែង"} [{ctx.eq_basket}]
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        {/* 3. BRANCHES ADMIN VIEW */}
        {currentUser && !currentUser.branchCode && activeTab === "branches" && (
          <div className="card">
            <div className="section-title">
              <span>គ្រប់គ្រងតារាងសាខា (Branches Table — Admin)</span>
              <span className="hint">រក្សាទុកក្នុង Supabase ដោយស្វ័យប្រវត្តិ</span>
            </div>
            <div
              className="grid-3"
              style={{
                background: "#f8fafc",
                padding: 16,
                borderRadius: 10,
                border: "1px solid var(--border)",
                marginBottom: 20,
              }}
            >
              <div className="form-group">
                <label>
                  កូដសាខា (Code) <span className="req">*</span>
                </label>
                <input
                  type="text"
                  value={bCode}
                  placeholder="ឧ. MONA, PNPA"
                  onChange={(e) => setBCode(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>
                  ខេត្ត/រាជធានី (Province in Khmer) <span className="req">*</span>
                </label>
                <input
                  type="text"
                  value={bProvKh}
                  placeholder="ឧ. មណ្ឌលគិរី"
                  onChange={(e) => setBProvKh(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>ឈ្មោះនាយកសាខា (អក្សរខ្មែរ)</label>
                <input
                  type="text"
                  value={bDirKh}
                  placeholder="ឧ. លាង រដ្ឋា"
                  onChange={(e) => setBDirKh(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>
                  ឈ្មោះនាយកសាខា (អក្សរឡាតាំង) <span className="req">*</span>
                </label>
                <input
                  type="text"
                  value={bDirLatin}
                  placeholder="ឧ. Leang Ratha"
                  onChange={(e) => setBDirLatin(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>ទម្រង់ឈ្មោះក្នុងតួកិច្ចសន្យា</label>
                <select value={bFormat} onChange={(e) => setBFormat(e.target.value as any)}>
                  <option value="khmer">khmer (បង្ហាញឈ្មោះខ្មែរក្នុងតួកិច្ចសន្យា)</option>
                  <option value="latin">latin (បង្ហាញឈ្មោះឡាតាំងក្នុងតួកិច្ចសន្យា)</option>
                </select>
              </div>
              <div className="form-group">
                <label>លេខរៀងកិច្ចសន្យាបន្ទាប់ (next_seq)</label>
                <input
                  type="number"
                  value={bSeq}
                  min={1}
                  onChange={(e) => setBSeq(parseInt(e.target.value, 10) || 1)}
                />
              </div>
              <div className="form-group">
                <label>អាសយដ្ឋានសាខា (Address EN)</label>
                <input
                  type="text"
                  value={bAddrEn}
                  placeholder="House No., Street, Sangkat, Khan/Municipality, Province"
                  onChange={(e) => setBAddrEn(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>អាសយដ្ឋានសាខា (Address KH)</label>
                <input
                  type="text"
                  value={bAddrKh}
                  placeholder="ផ្ទះលេខ ផ្លូវ សង្កាត់ ក្រុង/ខណ្ឌ ខេត្ត/រាជធានី"
                  onChange={(e) => setBAddrKh(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>លេខទូរស័ព្ទសាខា (Phone)</label>
                <input
                  type="text"
                  value={bPhone}
                  placeholder="88168168"
                  onChange={(e) => setBPhone(e.target.value)}
                />
              </div>
              <div style={{ gridColumn: "1 / -1", display: "flex", gap: 10 }}>
                <button className="btn btn-preview btn-sm" onClick={handleSaveBranch}>
                  រក្សាទុកសាខា (Save / Update Branch)
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>កូដ (code)</th>
                    <th>ខេត្ត/រាជធានី (province_kh)</th>
                    <th>នាយកសាខាខ្មែរ</th>
                    <th>នាយកសាខាឡាតាំង</th>
                    <th>អាសយដ្ឋាន (Address EN)</th>
                    <th>ទូរស័ព្ទ (Phone)</th>
                    <th>body_name_format</th>
                    <th>លេខកិច្ចសន្យាបន្ទាប់</th>
                    <th>សកម្មភាព</th>
                  </tr>
                </thead>
                <tbody>
                  {branches.map((b) => (
                    <tr key={b.code}>
                      <td>
                        <strong>{b.code}</strong>
                      </td>
                      <td>{b.province_kh}</td>
                      <td>{b.director_kh || "(ទទេ)"}</td>
                      <td>{b.director_latin}</td>
                      <td style={{ maxWidth: 260, fontSize: "0.82rem" }}>
                        {b.address_en || "(ទទេ)"}
                      </td>
                      <td>{b.phone || "(ទទេ)"}</td>
                      <td>
                        <span className={`badge ${b.body_name_format === "khmer" ? "badge-new" : "badge-old"}`}>
                          {b.body_name_format}
                        </span>
                      </td>
                      <td>
                        <code>{b.next_contract_no}</code> (seq: {b.next_seq})
                      </td>
                      <td>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setBCode(b.code);
                            setBProvKh(b.province_kh);
                            setBDirKh(b.director_kh || "");
                            setBDirLatin(b.director_latin);
                            setBFormat(b.body_name_format);
                            setBSeq(b.next_seq);
                            setBAddrEn(b.address_en || "");
                            setBAddrKh(b.address_kh || "");
                            setBPhone(b.phone || "");
                          }}
                        >
                          កែប្រែ
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. AGENTS DATABASE VIEW */}
        {currentUser && activeTab === "agents" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 18 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <h2 style={{ fontSize: 22, fontWeight: 700, margin: 0, color: "#0f172a" }}>
                  Agents Database {currentUser?.branchCode ? `— សាខា ${currentUser.branchCode}` : ""}
                </h2>
                <span style={{ fontSize: 15, color: "#64748b", fontWeight: 500 }}>
                  ទិន្នន័យភ្នាក់ងារ និង ការនាំចូល
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                  នាំចូល Excel / CSV
                  <input
                    type="file"
                    accept=".xlsx,.csv"
                    style={{ display: "none" }}
                    onChange={handleImportAgents}
                  />
                </label>
                <a href="/api/agents/export" className="btn btn-secondary btn-sm">
                  នាំចេញ CSV
                </a>
              </div>
            </div>

            {/* Direct Add/Edit Agent Card */}
            <div className="mini-card">
              <div className="mini-card-title">
                <span>{agEditId ? `កែប្រែព័ត៌មានភ្នាក់ងារ (ID: ${agEditId})` : "បន្ថែមភ្នាក់ងារថ្មី (Add Agent)"}</span>
              </div>
              <div className="grid-4">
                <div className="form-group">
                  <label>
                    សាខា (Branch) <span className="req">*</span>
                  </label>
                  <select
                    value={agBranch}
                    onChange={(e) => setAgBranch(e.target.value)}
                    disabled={Boolean(currentUser?.branchCode)}
                  >
                    {branches.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.code} — {b.province_kh}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>
                    កូដភ្នាក់ងារ (Agent Code) <span className="req">*</span>
                  </label>
                  <input
                    type="text"
                    value={agCode}
                    placeholder="ឧ. MONA011"
                    onChange={(e) => setAgCode(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>
                    ឈ្មោះខ្មែរ <span className="req">*</span>
                  </label>
                  <input
                    type="text"
                    value={agNameKh}
                    placeholder="ឧ. ប៉ា ចំរើន"
                    onChange={(e) => setAgNameKh(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>ឈ្មោះឡាតាំង</label>
                  <input
                    type="text"
                    value={agNameLatin}
                    placeholder="ឧ. Pa Chamroun"
                    onChange={(e) => {
                      const v = e.target.value;
                      setAgNameLatin(v);
                      if (!agBankAccName || agBankAccName === agNameLatin.toUpperCase()) {
                        setAgBankAccName(v.toUpperCase());
                      }
                    }}
                  />
                </div>
                <div className="form-group">
                  <label>
                    អត្តសញ្ញាណប័ណ្ណ <span className="req">*</span>
                  </label>
                  <input
                    type="text"
                    value={agIdNo}
                    placeholder="ឧ. 230067812"
                    onChange={(e) => setAgIdNo(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>
                    ទូរស័ព្ទ <span className="req">*</span>
                  </label>
                  <input
                    type="text"
                    value={agPhone}
                    placeholder="ឧ. 060363691"
                    onChange={(e) => setAgPhone(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>ធនាគារ</label>
                  <input
                    type="text"
                    value={agBankName}
                    onChange={(e) => setAgBankName(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>លេខគណនីធនាគារ</label>
                  <input
                    type="text"
                    value={agBankNo}
                    placeholder="ឧ. 060363691"
                    onChange={(e) => setAgBankNo(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>ឈ្មោះម្ចាស់កុង (Bank Account Name)</label>
                  <input
                    type="text"
                    value={agBankAccName}
                    placeholder="ឧ. PA CHAMROUN"
                    onChange={(e) => setAgBankAccName(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>ថ្ងៃចុះកិច្ចសន្យា (Sign Date)</label>
                  <input
                    type="text"
                    value={agSignDate}
                    placeholder="DD/MM/YYYY (ឧ. 09/12/2026)"
                    onChange={(e) => setAgSignDate(e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                  <label>អាសយដ្ឋានពេញលេញ</label>
                  <input
                    type="text"
                    value={agAddr}
                    placeholder="ផ្លូវ... ភូមិ... ឃុំ... ស្រុក... ខេត្ត..."
                    onChange={(e) => setAgAddr(e.target.value)}
                  />
                </div>
              </div>
              <div style={{ marginTop: 14, display: "flex", gap: 10 }}>
                <button className="btn btn-primary btn-sm" onClick={handleSaveAgentDirect}>
                  {agEditId ? "រក្សាទុកការកែប្រែ (Update Agent)" : "រក្សាទុកភ្នាក់ងារ (Save Agent)"}
                </button>
                {agEditId && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setAgEditId(null);
                      setAgCode("");
                      setAgNameKh("");
                      setAgNameLatin("");
                      setAgIdNo("");
                      setAgPhone("");
                      setAgBankName("eMoney");
                      setAgBankAccName("");
                      setAgBankNo("");
                      setAgSignDate("");
                      setAgAddr("");
                    }}
                  >
                    បោះបង់ (Cancel)
                  </button>
                )}
              </div>
            </div>

            {/* Search & Table Card */}
            <div className="mini-card">
              <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", marginBottom: 14 }}>
                <div style={{ flex: 1, minWidth: "min(100%, 240px)" }}>
                  <input
                    type="text"
                    value={dbAgentSearch}
                    placeholder="ស្វែងរកតាម កូដភ្នាក់ងារ, ឈ្មោះខ្មែរ, ឈ្មោះឡាតាំង, លេខទូរស័ព្ទ..."
                    onChange={(e) => setDbAgentSearch(e.target.value)}
                  />
                </div>
                <span className="badge badge-new">
                  បង្ហាញ៖ {agents.length} / {agentsTotal} នាក់
                </span>
              </div>

              <div
                className="table-wrap"
                style={{ maxHeight: "68vh", overflowY: "auto" }}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  if (
                    agentsHasMore &&
                    !agentsLoadingMore &&
                    el.scrollTop + el.clientHeight >= el.scrollHeight - 200
                  ) {
                    fetchDbAgentsPage(agents.length, dbAgentSearch, true);
                  }
                }}
              >
                <table>
                  <thead style={{ position: "sticky", top: 0, zIndex: 1, background: "#f8fafc" }}>
                    <tr>
                      <th>ID</th>
                      <th>សាខា</th>
                      <th>កូដភ្នាក់ងារ</th>
                      <th>ឈ្មោះខ្មែរ</th>
                      <th>ឈ្មោះឡាតាំង</th>
                      <th>អត្តសញ្ញាណប័ណ្ណ</th>
                      <th>ទូរស័ព្ទ</th>
                      <th>ថ្ងៃចុះកិច្ចសន្យា (Sign Date)</th>
                      <th>គណនីធនាគារ</th>
                      <th style={{ minWidth: 240 }}>អាសយដ្ឋាន</th>
                      <th>សកម្មភាព</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agents.length === 0 && !agentsLoadingMore ? (
                      <tr>
                        <td colSpan={11} style={{ textAlign: "center", color: "var(--muted)", padding: "18px" }}>
                          រកមិនឃើញភ្នាក់ងារទេ
                        </td>
                      </tr>
                    ) : (
                      agents.map((ag) => (
                        <tr key={ag.id}>
                          <td className="nowrap" style={{ color: "var(--muted)" }}>{ag.id}</td>
                          <td className="nowrap">
                            <span className="badge badge-new">{agentBranchCode(ag, branches)}</span>
                          </td>
                          <td className="nowrap">
                            <span className="badge badge-old">{ag.agent_code || "-"}</span>
                          </td>
                          <td className="nowrap">
                            <strong>{ag.name_kh}</strong>
                          </td>
                          <td style={{ minWidth: 130 }}>{ag.name_latin}</td>
                          <td className="nowrap">{ag.id_number}</td>
                          <td className="nowrap">{ag.phone}</td>
                          <td className="nowrap">{ag.sign_date || "-"}</td>
                          <td style={{ minWidth: 180 }}>
                            {ag.bank_name}: {ag.bank_account_no} ({ag.bank_account_name})
                          </td>
                          <td style={{ minWidth: 240, lineHeight: 1.45, color: "var(--text-secondary)" }}>
                            {ag.address_full}
                          </td>
                          <td className="nowrap">
                            <div style={{ display: "flex", gap: 6, flexWrap: "nowrap" }}>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setAgEditId(ag.id);
                                  setAgBranch(agentBranchCode(ag, branches));
                                  setAgCode(ag.agent_code || "");
                                  setAgNameKh(ag.name_kh || "");
                                  setAgNameLatin(ag.name_latin || "");
                                  setAgIdNo(ag.id_number || "");
                                  setAgPhone(ag.phone || "");
                                  setAgBankName(ag.bank_name || "eMoney");
                                  setAgBankAccName(ag.bank_account_name || ag.name_latin || "");
                                  setAgBankNo(ag.bank_account_no || "");
                                  setAgSignDate(ag.sign_date || "");
                                  setAgAddr(ag.address_full || "");
                                  window.scrollTo({ top: 0, behavior: "smooth" });
                                }}
                              >
                                កែប្រែ
                              </button>
                              <button
                                className="btn btn-docx btn-sm"
                                onClick={() => {
                                  openContractFlow("OLD");
                                  fillFormFromAgent(ag, true);
                                }}
                              >
                                បោះពុម្ពទម្រង់ចាស់
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ color: "#ef4444", borderColor: "#fca5a5" }}
                                onClick={() => handleDeleteAgent(ag)}
                              >
                                លុប (Delete)
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                    {(agentsLoadingMore || agentsHasMore) && (
                      <tr>
                        <td colSpan={11} style={{ textAlign: "center", color: "var(--muted)", padding: "14px" }}>
                          {agentsLoadingMore
                            ? "កំពុងផ្ទុកទិន្នន័យបន្ថែម... (Loading...)"
                            : `អូសចុះក្រោមដើម្បីផ្ទុកបន្ថែម (${agents.length} / ${agentsTotal} នាក់)`}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 5. HISTORY VIEW */}
        {currentUser && activeTab === "history" && (
          <ContractHistoryView
            contracts={recentContracts}
            currentUser={currentUser}
            onRefresh={refreshContractsHistory}
            isRefreshing={historyRefreshing}
          />
        )}

        {/* 6. SETTINGS VIEW */}
        {currentUser && !currentUser.branchCode && activeTab === "settings" && (
          <div className="card">
            <div className="section-title">
              <span>ការកំណត់ទម្រង់លេខ និង បញ្ជី Tags ក្នុងគំរូ Word (.docx)</span>
            </div>
            <div
              className="grid-2"
              style={{
                background: "#f8fafc",
                padding: 16,
                borderRadius: 10,
                border: "1px solid var(--border)",
                marginBottom: 24,
              }}
            >
              <div className="form-group">
                <label>ទម្រង់លេខលំនាំដើមសម្រាប់កិច្ចសន្យាភ្នាក់ងារថ្មី (NEW Template)</label>
                <select
                  value={settings.new_digit_style}
                  onChange={(e) =>
                    setSettings({ ...settings, new_digit_style: e.target.value as any })
                  }
                >
                  <option value="khmer">លេខខ្មែរ (០១២៣៤៥៦៧៨៩)</option>
                  <option value="latin">លេខឡាតាំង (0123456789)</option>
                </select>
              </div>
              <div className="form-group">
                <label>ទម្រង់លេខលំនាំដើមសម្រាប់កិច្ចសន្យាភ្នាក់ងារចាស់ (OLD Template)</label>
                <select
                  value={settings.old_digit_style}
                  onChange={(e) =>
                    setSettings({ ...settings, old_digit_style: e.target.value as any })
                  }
                >
                  <option value="latin">លេខឡាតាំង (0123456789)</option>
                  <option value="khmer">លេខខ្មែរ (០១២៣៤៥៦៧៨៩)</option>
                </select>
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <button className="btn btn-preview btn-sm" onClick={handleSaveSettings}>
                  រក្សាទុកការកំណត់ (Save Settings)
                </button>
              </div>
            </div>

            <h3 className="section-title">
              បញ្ជី Tags ក្នុងគំរូទី ១៖ new_agreement_template.docx (ភ្នាក់ងារថ្មី)
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ទីតាំងក្នុងឯកសារ</th>
                    <th>Tag</th>
                    <th>អត្ថបទគំរូដើមដែលត្រូវបានជំនួស</th>
                    <th>ការពិពណ៌នា</th>
                  </tr>
                </thead>
                <tbody>
                  {initialData.tag_reference?.new_template?.map((item, idx) => (
                    <tr key={idx}>
                      <td>{item.location}</td>
                      <td>
                        <code>{item.tag}</code>
                      </td>
                      <td>{item.original_text}</td>
                      <td>{item.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="section-title" style={{ marginTop: 28 }}>
              បញ្ជី Tags ក្នុងគំរូទី ២៖ old_agreement_template.docx (ភ្នាក់ងារចាស់)
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ទីតាំងក្នុងឯកសារ</th>
                    <th>Tag</th>
                    <th>អត្ថបទគំរូដើមដែលត្រូវបានជំនួស</th>
                    <th>ការពិពណ៌នា</th>
                  </tr>
                </thead>
                <tbody>
                  {initialData.tag_reference?.old_template?.map((item, idx) => (
                    <tr key={idx}>
                      <td>{item.location}</td>
                      <td>
                        <code>{item.tag}</code>
                      </td>
                      <td>{item.original_text}</td>
                      <td>{item.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ marginTop: 28, paddingTop: 20, borderTop: "1px solid var(--border)" }}>
              <h3 className="section-title">
                គ្រប់គ្រងគណនីអ្នកប្រើប្រាស់ (User Accounts)
              </h3>
              <form
                onSubmit={handleSaveAuthUser}
                className="grid-4"
                style={{
                  background: "#f8fafc",
                  padding: 16,
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  marginBottom: 16,
                }}
              >
                <div className="form-group">
                  <label>ឈ្មោះគណនី (Username) *</label>
                  <input
                    type="text"
                    required
                    value={newUserUsername}
                    placeholder="ឧ. MONA, BAT, staff1..."
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewUserUsername(val);
                      const matched = branches.find((b) => b.code.toUpperCase() === val.trim().toUpperCase());
                      if (matched) {
                        setNewUserBranchCode(matched.code);
                        if (!newUserDisplayName) {
                          setNewUserDisplayName(`សាខា ${matched.code}`);
                        }
                      }
                    }}
                  />
                  <span className="hint" style={{ fontSize: "0.75rem", color: "#64748b" }}>
                    បើប្រើឈ្មោះកូដសាខា (ឧ. MONA) គណនីនឹងត្រូវកំណត់ទៅសាខានោះដោយស្វ័យប្រវត្តិ
                  </span>
                </div>
                <div className="form-group">
                  <label>ឈ្មោះបង្ហាញ (Display Name)</label>
                  <input
                    type="text"
                    value={newUserDisplayName}
                    placeholder="ឧ. Admin Staff"
                    onChange={(e) => setNewUserDisplayName(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>ពាក្យសម្ងាត់ថ្មី (Password) *</label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={newUserPassword}
                    placeholder="យ៉ាងតិច ៤ តួអក្សរ"
                    onChange={(e) => setNewUserPassword(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>តួនាទី (Role)</label>
                  <select
                    value={newUserRole}
                    onChange={(e) =>
                      setNewUserRole(e.target.value === "admin" ? "admin" : "staff")
                    }
                  >
                    <option value="staff">Staff (បុគ្គលិក)</option>
                    <option value="admin">Admin (អ្នកគ្រប់គ្រង)</option>
                  </select>
                </div>
                <div className="form-group" style={{ gridColumn: "1 / span 2" }}>
                  <label>កំណត់សាខា (Branch Scope)</label>
                  <select
                    value={newUserBranchCode}
                    onChange={(e) => setNewUserBranchCode(e.target.value)}
                  >
                    <option value="">-- គ្រប់សាខា / All Branches (Superadmin) --</option>
                    {branches.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.code} — {b.province_kh}
                      </option>
                    ))}
                  </select>
                  <span className="hint" style={{ fontSize: "0.75rem", color: "#64748b" }}>
                    បើជ្រើសរើសសាខា គណនីនេះនឹងអាចមើលឃើញ និងគ្រប់គ្រងតែទិន្នន័យសាខានោះប៉ុណ្ណោះ
                  </span>
                </div>
                <div style={{ gridColumn: "1 / -1" }}>
                  <button type="submit" className="btn btn-primary btn-sm">
                    បន្ថែម ឬ ប្តូរពាក្យសម្ងាត់គណនី (Save User)
                  </button>
                </div>
              </form>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Username</th>
                      <th>Display Name</th>
                      <th>Role</th>
                      <th>សាខា (Branch)</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {authUsers.map((u) => {
                      const branchScope = u.branchCode || (branches.find((b) => b.code.toUpperCase() === u.username.toUpperCase())?.code);
                      return (
                        <tr key={u.username}>
                          <td><strong>{u.username}</strong></td>
                          <td>{u.displayName}</td>
                          <td><span className="badge badge-new">{u.role}</span></td>
                          <td>
                            {branchScope ? (
                              <span className="badge badge-old">សាខា {branchScope}</span>
                            ) : (
                              <span style={{ fontSize: "0.82rem", color: "var(--muted)" }}>គ្រប់សាខា (All)</span>
                            )}
                          </td>
                          <td className="nowrap">
                            {currentUser && u.username.toLowerCase() !== currentUser.username.toLowerCase() ? (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleDeleteAuthUser(u.username)}
                              >
                                លុប (Delete)
                              </button>
                            ) : (
                              <span style={{ fontSize: "0.82rem", color: "var(--muted)" }}>គណនីបច្ចុប្បន្ន</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 7. ADMIN SECURITY LOGS VIEW */}
        {currentUser && currentUser.role === "admin" && !currentUser.branchCode && activeTab === "security" && (
          <SecurityLogsTab onToast={showStatus} />
        )}
      </div>

      {/* LOGIN MODAL */}
      {loginModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            backdropFilter: "blur(3px)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={() => setLoginModalOpen(false)}
        >
          <div
            className="card"
            style={{
              width: "100%",
              maxWidth: 420,
              margin: 0,
              padding: "26px 24px",
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.2)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ marginBottom: 18 }}>
              <h3 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 800, color: "#0f172a" }}>
                ចូលប្រព័ន្ធ (Login)
              </h3>
              <p style={{ margin: "4px 0 0", fontSize: "0.86rem", color: "var(--muted)" }}>
                សូមចូលគណនីដើម្បីមើល និងគ្រប់គ្រងមុខងារទាំងអស់
              </p>
            </div>

            {loginError && (
              <div className="alert alert-error" style={{ marginBottom: 14 }}>
                {loginError}
              </div>
            )}

            <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="form-group">
                <label>ឈ្មោះអ្នកប្រើប្រាស់ ឬ អ៊ីម៉ែល (Username / Email)</label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={loginUsername}
                  placeholder="admin"
                  onChange={(e) => setLoginUsername(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>ពាក្យសម្ងាត់ (Password)</label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  placeholder="••••••••"
                  onChange={(e) => setLoginPassword(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  disabled={loginLoading}
                >
                  {loginLoading ? "កំពុងផ្ទៀងផ្ទាត់..." : "ចូលប្រព័ន្ធ (Login)"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setLoginModalOpen(false)}
                >
                  បោះបង់
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
