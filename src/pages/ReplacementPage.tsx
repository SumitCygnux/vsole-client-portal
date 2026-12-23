import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileTextOutlined, CheckCircleOutlined, CheckCircleFilled, CloseCircleOutlined, CloseCircleFilled, EnvironmentOutlined, CopyOutlined, EditOutlined, ReloadOutlined, ExportOutlined, SearchOutlined, LoadingOutlined } from '@ant-design/icons'
import { Input, Select, message, Checkbox } from 'antd'
import dayjs from 'dayjs'

import { get, post, patch } from '@/helpers/api_helper'
import { CREATE_REPLACEMENT_DETAIL, UPDATE_REPLACEMENT_DETAIL, GET_REPLACEMENT_DETAILS, GET_COMPLAINT_BY_NO, GET_PIN_DROPDOWN, GET_COMPLAINTS, VERIFY_GST_DETAILS, PUBLIC_VERIFY_GST_DETAILS } from '@/helpers/url_helper'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { ROUTES } from '@/constants/app'
import { Button } from '@/components/ui/Button'
import { buildGoogleMapLink, normalizeExternalMapUrl } from '@/utils/googleMaps'

const GST_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[Z0-9A-Z]{1}[0-9A-Z]{1}$/

const { TextArea } = Input

export const FORM_TYPE_OPTIONS = [
  { value: 'replacement', label: 'Replacement' },
  { value: 'repair', label: 'Repair' },
  { value: 'replacement_test', label: 'Replacement Test' },
]

type Complaint = {
  id: string
  complaint_no: string
  capacity: string
  product_name?: string
  serialNo: string
  phase?: string
  status: 'open' | 'closed'
  company_id?: string
  location_id?: string
  fin_year?: string
}

type FormErrors = Record<string, string>

const DRAFT_STORAGE_KEY = 'vsole_replacement_form_draft'

interface FormDraft {
  complaintNo: string
  selectedComplaint: Complaint | null
  capacityRight: boolean | null
  serialNoRight: boolean | null
  correctCapacity: string
  correctSerialNo: string
  epcName: string
  epcGstNo: string
  dispatchAddress: string
  googleMapLink?: string
  isCustomMapLink?: boolean
  pincode: string
  pincodeId: string | null
  selectedPin: any
  clientContactNo: string
  receiverName: string
  receiverContactNumber: string
  typeOfForm: string
  verifyGst: boolean
  gstVerified?: boolean
  timestamp: number
}

const getSavedDraft = (urlComplaint?: string | null): FormDraft | null => {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY)
    if (!raw) return null
    const parsed: FormDraft = JSON.parse(raw)
    // Expire draft after 24 hours
    if (Date.now() - (parsed.timestamp || 0) > 24 * 60 * 60 * 1000) {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
      return null
    }
    // If URL has a specific complaint and draft is for a different one, ignore draft
    if (urlComplaint && parsed.complaintNo && parsed.complaintNo !== urlComplaint) {
      return null
    }
    return parsed
  } catch (e) {
    return null
  }
}

function ReplacementPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const complaintQuery = searchParams.get('complaint_no')
  const idQuery = searchParams.get('id')
  const isEditMode = !!idQuery
  const [loadingRecord, setLoadingRecord] = useState(false)
  const [recordStatus, setRecordStatus] = useState<string>('')

  const initialDraft = useMemo(() => {
    if (isEditMode) return null
    return getSavedDraft(complaintQuery)
  }, [isEditMode, complaintQuery])

  const [formDate] = useState(() => dayjs())

  const [complaintSearch, setComplaintSearch] = useState(() => initialDraft?.complaintNo || complaintQuery || '')
  const [selectedComplaint, setSelectedComplaint] = useState<Complaint | null>(() => initialDraft?.selectedComplaint || null)
  const [complaintError, setComplaintError] = useState('')

  const [capacityRight, setCapacityRight] = useState<boolean | null>(() => initialDraft ? initialDraft.capacityRight : true)
  const [serialNoRight, setSerialNoRight] = useState<boolean | null>(() => initialDraft ? initialDraft.serialNoRight : true)
  const [correctCapacity, setCorrectCapacity] = useState(() => (initialDraft?.correctCapacity || '').toUpperCase())
  const [correctSerialNo, setCorrectSerialNo] = useState(() => (initialDraft?.correctSerialNo || '').toUpperCase())

  const [epcName, setEpcName] = useState(() => (initialDraft?.epcName || '').toUpperCase())
  const [epcGstNo, setEpcGstNo] = useState(() => (initialDraft?.epcGstNo || '').toUpperCase())
  const [dispatchAddress, setDispatchAddress] = useState(() => (initialDraft?.dispatchAddress || '').toUpperCase())
  const [customGoogleMapLink, setCustomGoogleMapLink] = useState(() => initialDraft?.googleMapLink || '')
  const [isCustomMapLink, setIsCustomMapLink] = useState(() => Boolean(initialDraft?.isCustomMapLink))
  const [isEditingMapLink, setIsEditingMapLink] = useState(false)
  const [pincode, setPincode] = useState(() => initialDraft?.pincode || '')
  const [pincodeId, setPincodeId] = useState<string | null>(() => initialDraft?.pincodeId || null)
  const [selectedPin, setSelectedPin] = useState<any>(() => initialDraft?.selectedPin || null)
  const [clientContactNo, setClientContactNo] = useState(() => initialDraft?.clientContactNo || '')
  const [receiverName, setReceiverName] = useState(() => (initialDraft?.receiverName || '').toUpperCase())
  const [receiverContactNumber, setReceiverContactNumber] = useState(() => initialDraft?.receiverContactNumber || '')
  const [typeOfForm, setTypeOfForm] = useState<string>(() => initialDraft?.typeOfForm || 'replacement')

  const [verifyGst, setVerifyGst] = useState(() => initialDraft?.verifyGst ?? true)
  const [gstVerifyLoading, setGstVerifyLoading] = useState(false)
  const [gstVerified, setGstVerified] = useState(() => Boolean(initialDraft?.gstVerified))
  const [gstVerifyError, setGstVerifyError] = useState('')
  const [gstVerifiedStatus, setGstVerifiedStatus] = useState('')
  const [gstPortalUnavailable, setGstPortalUnavailable] = useState(false)
  const lastVerifiedGstRef = useRef<string>(initialDraft?.gstVerified ? (initialDraft?.epcGstNo || '').toUpperCase() : '')

  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState<FormErrors>({})
  const [complaintOptions, setComplaintOptions] = useState<{ label: string, value: string }[]>(() => {
    const saved = initialDraft?.complaintNo || complaintQuery
    return saved ? [{ label: saved, value: saved }] : []
  })
  const [fetchingComplaints, setFetchingComplaints] = useState(false)

  const [complaintPage, setComplaintPage] = useState(1)
  const [hasMoreComplaints, setHasMoreComplaints] = useState(true)
  const [complaintSearchTerm, setComplaintSearchTerm] = useState('')

  const fetchComplaints = useCallback(async (search = '', page = 1, append = false) => {
    setFetchingComplaints(true)
    try {
      const userRole = localStorage.getItem('customerRole') || 'customer'
      const customerId = localStorage.getItem('customerId')
      let url = `${GET_COMPLAINTS}?limit=10&page=${page}&search=${encodeURIComponent(search)}&exclude_replaced=true&review_status=replacement,replacement_test`

      // If admin, they can access all complaints without company/location/fin_year or customer_id restrictions
      // If regular customer, restrict strictly to their own customer_id
      if (userRole !== 'admin' && customerId) {
        url += `&customer_id=${encodeURIComponent(customerId)}`
      }
      const res = await get(url)
      if (res.success && res.data) {
        const newOptions = res.data.map((c: any) => ({
          label: c.complaint_no,
          value: c.complaint_no
        }))
        setComplaintOptions(prev => {
          const merged = append ? [...prev, ...newOptions] : newOptions
          const activeComplaint = complaintSearch || selectedComplaint?.complaint_no
          if (activeComplaint && !merged.some(o => o.value === activeComplaint)) {
            return [{ label: activeComplaint, value: activeComplaint }, ...merged]
          }
          return merged
        })
        setHasMoreComplaints(page < (res.pagination?.totalPages || 1))
        setComplaintPage(page)
      }
    } catch (error) {
      console.error(error)
    } finally {
      setFetchingComplaints(false)
    }
  }, [complaintSearch, selectedComplaint?.complaint_no])

  useEffect(() => {
    if (localStorage.getItem('authToken')) {
      fetchComplaints('', 1, false)
    }
  }, [fetchComplaints])

  const handlePopupScroll = (e: any) => {
    const { target } = e;
    if (target.scrollTop + target.offsetHeight >= target.scrollHeight - 20) {
      if (hasMoreComplaints && !fetchingComplaints) {
        fetchComplaints(complaintSearchTerm, complaintPage + 1, true)
      }
    }
  }

  const complaintDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleDropdownSearch = (val: string) => {
    setComplaintSearchTerm(val)
    if (complaintDebounceRef.current) clearTimeout(complaintDebounceRef.current)
    complaintDebounceRef.current = setTimeout(() => {
      fetchComplaints(val, 1, false)
    }, 300)
  }

  const [pincodes, setPincodes] = useState<any[]>(() => {
    if (initialDraft?.selectedPin) {
      return [initialDraft.selectedPin]
    }
    return []
  })
  const [fetchingPincodes, setFetchingPincodes] = useState(false)
  const [pincodePage, setPincodePage] = useState(1)
  const [hasMorePincodes, setHasMorePincodes] = useState(true)
  const [pincodeSearchTerm, setPincodeSearchTerm] = useState('')

  const pincodesReqRef = useRef(0)
  const fetchPincodes = useCallback(async (search = '', page = 1, append = false) => {
    const reqId = ++pincodesReqRef.current
    setFetchingPincodes(true)
    try {
      const res = await get(`${GET_PIN_DROPDOWN}?limit=50&page=${page}&search=${encodeURIComponent(search)}`)
      if (reqId !== pincodesReqRef.current) return
      if (res.status && res.data) {
        setPincodes(prev => {
          const list = append ? [...prev, ...res.data] : res.data
          if (selectedPin && !list.some((p: any) => p.id === selectedPin.id)) {
            return [selectedPin, ...list]
          }
          return list
        })
        setHasMorePincodes(page < (res.pagination?.totalPages || 1))
        setPincodePage(page)
      }
    } catch (error) {
      if (reqId !== pincodesReqRef.current) return
      console.error(error)
    } finally {
      if (reqId === pincodesReqRef.current) setFetchingPincodes(false)
    }
  }, [selectedPin])

  useEffect(() => {
    fetchPincodes('', 1, false)
  }, [fetchPincodes])

  const handlePincodePopupScroll = (e: any) => {
    const { target } = e;
    if (target.scrollTop + target.offsetHeight >= target.scrollHeight - 20) {
      if (hasMorePincodes && !fetchingPincodes) {
        fetchPincodes(pincodeSearchTerm, pincodePage + 1, true)
      }
    }
  }

  const pincodeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handlePincodeSearch = (val: string) => {
    setPincodeSearchTerm(val)
    if (pincodeDebounceRef.current) clearTimeout(pincodeDebounceRef.current)
    pincodeDebounceRef.current = setTimeout(() => {
      fetchPincodes(val, 1, false)
    }, 300)
  }

  const state = useMemo(() => {
    if (selectedPin) {
      return (
        selectedPin.state_id?.name ||
        selectedPin.state_id?.state_name ||
        selectedPin.state_name ||
        selectedPin.state ||
        ''
      )
    }
    return ''
  }, [selectedPin])

  const city = useMemo(() => {
    if (selectedPin) {
      return (
        selectedPin.city_id?.name ||
        selectedPin.city_id?.city_name ||
        selectedPin.city_name ||
        selectedPin.city ||
        ''
      )
    }
    return ''
  }, [selectedPin])

  const autoGoogleMapLink = useMemo(() => {
    return buildGoogleMapLink({
      address: dispatchAddress,
      city,
      state,
      pincode,
    })
  }, [dispatchAddress, city, state, pincode])

  const effectiveGoogleMapLink = useMemo(() => {
    if (isCustomMapLink) {
      return normalizeExternalMapUrl(customGoogleMapLink)
    }
    return autoGoogleMapLink
  }, [isCustomMapLink, customGoogleMapLink, autoGoogleMapLink])

  const pincodeOptions = useMemo(() => {
    const list = [...pincodes]
    if (selectedPin && !list.some(p => p.id === selectedPin.id)) {
      list.unshift(selectedPin)
    }
    return list.map(p => ({ value: p.id, label: String(p.pinCode || p.pin_name || p.pincode || '') }))
  }, [pincodes, selectedPin])

  const autoVerifyGstIfReady = async (rawGst: string, forceVerify = false) => {
    const gst = String(rawGst || '')
      .toUpperCase()
      .replace(/[^0-9A-Z]/g, '')
      .slice(0, 15)

    if (gstVerifyLoading) return
    if (gst.length !== 15 || !GST_FORMAT_REGEX.test(gst)) {
      if (forceVerify) {
        const msg = 'Enter a valid 15-character GST number (e.g. 22AAAAA0000A1Z5)'
        setGstVerified(false)
        setGstVerifyError(msg)
        setErrors(prev => ({ ...prev, epcGstNo: msg }))
        message.error(msg)
      }
      return
    }
    if (!verifyGst && !forceVerify) return
    if (!forceVerify && lastVerifiedGstRef.current === gst && gstVerified) return

    setGstVerifyLoading(true)
    setGstVerifyError('')
    setGstPortalUnavailable(false)
    try {
      const endpoint = localStorage.getItem('authToken')
        ? VERIFY_GST_DETAILS
        : PUBLIC_VERIFY_GST_DETAILS
      const apiRes = await get(endpoint, { params: { gst } })
      const res = apiRes?.data ?? apiRes

      if (res?.status === 1 && !res?.response?.error && res?.response?.data) {
        const d = res.response.data || {}
        const tradeNam = d?.tradeNam || ''
        const lgnm = d?.lgnm || ''
        const gstin = String(d?.gstin || gst).toUpperCase()
        const addr = d?.pradr?.addr || {}
        const fullAddress = [
          addr?.bnm,
          addr?.flno,
          addr?.bno,
          addr?.st,
          addr?.loc,
          addr?.dst,
          addr?.stcd,
          addr?.pncd,
        ].filter(Boolean).join(', ')

        setEpcGstNo(gstin)
        setGstVerified(true)
        setGstVerifyError('')
        setGstVerifiedStatus(d?.sts ? String(d.sts) : '')
        setGstPortalUnavailable(false)
        lastVerifiedGstRef.current = gstin

        if (tradeNam || lgnm) {
          setEpcName((tradeNam || lgnm).toUpperCase())
        }
        if (fullAddress.trim()) {
          setDispatchAddress(fullAddress.trim().toUpperCase())
        }

        const clearedKeys: string[] = ['epcGstNo']
        if (tradeNam || lgnm) clearedKeys.push('epcName')
        if (fullAddress.trim()) clearedKeys.push('dispatchAddress')

        if (addr?.pncd) {
          const pncdStr = String(addr.pncd).trim()
          setPincode(pncdStr)
          clearedKeys.push('pincode')
          try {
            const pinRes = await get(`${GET_PIN_DROPDOWN}?limit=50&search=${encodeURIComponent(pncdStr)}`)
            const items = Array.isArray(pinRes?.data) ? pinRes.data : []
            const exactPin = items.find(
              (p: any) => String(p?.pinCode ?? p?.pin_name ?? p?.pincode ?? '') === pncdStr
            )
            if (exactPin && exactPin.id) {
              setPincodes(prev =>
                prev.some((p: any) => String(p.id) === String(exactPin.id))
                  ? prev
                  : [exactPin, ...prev]
              )
              setPincodeId(exactPin.id)
              setSelectedPin(exactPin)
              clearedKeys.push('city', 'state')
            } else {
              handlePincodeSearch(pncdStr)
            }
          } catch (pinErr) {
            console.error('Failed to auto-select pincode from GST details:', pinErr)
            handlePincodeSearch(pncdStr)
          }
        }

        setErrors(prev => {
          const next = { ...prev }
          clearedKeys.forEach(k => delete next[k])
          return next
        })

        message.success('GST verified and EPC details autofilled')
      } else {
        const msg =
          res?.response?.error ||
          res?.response?.message ||
          res?.message ||
          'Invalid or unverified GST number on GST portal'
        setGstVerified(false)
        setGstVerifiedStatus('')
        setGstVerifyError(msg)
        setErrors(prev => ({ ...prev, epcGstNo: msg }))
        message.error(msg)
      }
    } catch (e: any) {
      const statusCode = e?.response?.status
      const errMsg =
        e?.response?.data?.message ||
        e?.response?.data?.error ||
        e?.message ||
        'GST verification failed'
      const isProviderAuthIssue = /invalid credentials|unauthorized|api key|not configured|service unavailable/i.test(String(errMsg))
      setGstVerified(false)
      setGstVerifiedStatus('')
      if (statusCode === 400 && !isProviderAuthIssue) {
        setGstVerifyError(errMsg)
        setErrors(prev => ({ ...prev, epcGstNo: errMsg }))
        message.error(errMsg)
      } else {
        setGstPortalUnavailable(true)
        message.warning('GST verification service is unavailable (check backend CYGNUX credentials). Please verify details manually.')
      }
    } finally {
      setGstVerifyLoading(false)
    }
  }

  const [verifying, setVerifying] = useState(false)
  const lastVerifiedRef = useRef<string>(initialDraft?.complaintNo || '')
  const complaintPasteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const syncComplaintToUrl = (complaintNo: string | null) => {
    if (isEditMode) return
    try {
      const url = new URL(window.location.href)
      if (complaintNo) {
        url.searchParams.set('complaint_no', complaintNo)
      } else {
        url.searchParams.delete('complaint_no')
      }
      window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash)
    } catch (e) {
      // ignore
    }
  }

  const verifyComplaint = async (rawValue: string) => {
    const value = rawValue?.trim() || ''
    if (!value || value.length < 3) return
    if (lastVerifiedRef.current === value && selectedComplaint?.complaint_no === value) return
    lastVerifiedRef.current = value

    setVerifying(true)
    try {
      const token = localStorage.getItem('authToken')
      const url = token
        ? `${GET_COMPLAINT_BY_NO}?complaintNo=${encodeURIComponent(value)}`
        : `${GET_COMPLAINT_BY_NO}/${encodeURIComponent(value)}`
      const res = await get(url)
      const complaint = res.data

      if (complaint) {
        if (!isEditMode && complaint.is_form_fill) {
          setSelectedComplaint(null)
          setComplaintError('A replacement request has already been submitted for this complaint.')
          syncComplaintToUrl(null)
          return
        }

        if (complaint.status !== 'closed' && complaint.status !== 'resolved' && complaint.status !== 'cancelled') {
          const resolvedProd = (complaint.product_name && complaint.product_name.toLowerCase() !== 'finish good')
            ? complaint.product_name
            : (complaint.capacity && complaint.capacity.toLowerCase() !== 'finish good')
              ? complaint.capacity
              : (complaint.product_name || complaint.capacity || '-');

          setSelectedComplaint({
            id: complaint.id,
            complaint_no: complaint.complaint_no,
            capacity: resolvedProd,
            product_name: resolvedProd,
            serialNo: complaint.serial_number || complaint.serialNo || '-',
            phase: complaint.phase && complaint.phase !== '-' ? (complaint.phase.toLowerCase().includes('phase') ? complaint.phase : `${complaint.phase}-Phase`) : '1-Phase',
            status: complaint.status,
            company_id: complaint.company_id,
            location_id: complaint.location_id,
            fin_year: complaint.fin_year
          })
          setComplaintSearch(complaint.complaint_no)
          syncComplaintToUrl(complaint.complaint_no)
          setComplaintOptions(prev => {
            if (prev.some(o => o.value === complaint.complaint_no)) return prev
            return [{ label: complaint.complaint_no, value: complaint.complaint_no }, ...prev]
          })
          setComplaintError('')

          const isSameComplaint =
            selectedComplaint?.complaint_no === complaint.complaint_no ||
            initialDraft?.complaintNo === complaint.complaint_no
          if (!isSameComplaint) {
            setCapacityRight(true)
            setSerialNoRight(true)
            setCorrectCapacity('')
            setCorrectSerialNo('')
          }

          setErrors((prev) => {
            const next = { ...prev }
            delete next.complaintNo
            return next
          })
        } else {
          setSelectedComplaint(null)
          setComplaintError('This complaint is closed or resolved.')
          syncComplaintToUrl(null)
        }
      } else {
        setSelectedComplaint(null)
        setComplaintError('Complaint not found.')
        syncComplaintToUrl(null)
      }
    } catch (error) {
      setSelectedComplaint(null)
      setComplaintError('Complaint not found or invalid.')
      syncComplaintToUrl(null)
    } finally {
      setVerifying(false)
    }
  }

  const handleSelectComplaint = (value: string | undefined | null) => {
    if (!value) {
      lastVerifiedRef.current = ''
      setComplaintSearch('')
      setSelectedComplaint(null)
      setComplaintError('')
      try {
        localStorage.removeItem(DRAFT_STORAGE_KEY)
      } catch (e) {
        // ignore
      }
      syncComplaintToUrl(null)
      return
    }
    const trimmed = value.trim()
    setComplaintSearch(trimmed)
    verifyComplaint(trimmed)
  }

  useEffect(() => {
    if (complaintQuery) {
      handleSelectComplaint(complaintQuery)
    }
  }, [complaintQuery])

  useEffect(() => {
    if (idQuery) {
      const fetchRecord = async () => {
        setLoadingRecord(true)
        try {
          const res = await get(`${GET_REPLACEMENT_DETAILS}/${idQuery}`)
          const record = res.data
          if (record) {
            const rawStatus = String(record.status || '').trim().toLowerCase()
            setRecordStatus(rawStatus)
            if (rawStatus === 'approved') {
              message.warning('Approved replacement requests cannot be edited.')
              const userRole = localStorage.getItem('customerRole') || 'customer'
              if (userRole === 'admin') {
                navigate(ROUTES.ADMIN_REPLACEMENT_REQUESTS)
              } else {
                navigate(ROUTES.MY_REPLACEMENTS)
              }
              return
            }

            if (record.type_of_form) {
              setTypeOfForm(record.type_of_form.toLowerCase())
            }

            const compNo = record.complaint_number || record.complaint_no || record.complaint?.complaint_no || ''
            setComplaintSearch(compNo)
            lastVerifiedRef.current = compNo

            const resolvedProd = record.product_name || record.capacity || record.complaint?.product_name || '-'
            setSelectedComplaint({
              id: record.complaint_id || record.complaint?.id,
              complaint_no: compNo,
              capacity: resolvedProd,
              product_name: resolvedProd,
              serialNo: record.serial_no || record.complaint?.serial_number || '-',
              phase: record.phase && record.phase !== '-' ? (record.phase.toLowerCase().includes('phase') ? record.phase : `${record.phase}-Phase`) : '1-Phase',
              status: record.complaint?.status || 'open',
              company_id: record.company_id,
              location_id: record.location_id,
              fin_year: record.fin_year
            })

            setCapacityRight(record.capacity_right !== false)
            setSerialNoRight(record.serial_no_right !== false)
            if (record.capacity_right === false) {
              setCorrectCapacity((record.capacity || '').toUpperCase())
            }
            if (record.serial_no_right === false) {
              setCorrectSerialNo((record.serial_no || '').toUpperCase())
            }

            const loadedGst = (record.epc_gst_no || '').toUpperCase()
            setEpcName((record.epc_name || '').toUpperCase())
            setEpcGstNo(loadedGst)
            if (loadedGst && GST_FORMAT_REGEX.test(loadedGst)) {
              setGstVerified(true)
              setGstVerifyError('')
              lastVerifiedGstRef.current = loadedGst
            }
            setDispatchAddress((record.dispatch_address || '').toUpperCase())
            setPincode(record.pincode || '')
            setPincodeId(record.pincode_id || null)
            setClientContactNo(record.client_contact_no || '')
            setReceiverName((record.receiver_name || record.reciever_name || '').toUpperCase())
            setReceiverContactNumber(record.receiver_contact_no || record.reciever_contact_no || '')

            const recordAutoLink = buildGoogleMapLink({
              address: record.dispatch_address,
              city: record.city,
              state: record.state,
              pincode: record.pincode,
            })
            if (record.google_map_link && record.google_map_link.trim() && record.google_map_link.trim() !== recordAutoLink) {
              setCustomGoogleMapLink(record.google_map_link.trim())
              setIsCustomMapLink(true)
            } else {
              setCustomGoogleMapLink('')
              setIsCustomMapLink(false)
            }

            if (record.pincode) {
              handlePincodeSearch(record.pincode)
            }
            if (record.state || record.city) {
              setSelectedPin({
                state_id: { name: record.state, state_name: record.state },
                city_id: { name: record.city, city_name: record.city },
                id: record.pincode_id
              })
            }
          }
        } catch (error: any) {
          console.error(error)
          message.error(error?.response?.data?.message || 'Failed to load replacement details')
        } finally {
          setLoadingRecord(false)
        }
      }
      fetchRecord()
    }
  }, [idQuery])

  useEffect(() => {
    if (!localStorage.getItem('authToken')) {
      const timer = setTimeout(() => {
        if (complaintSearch.trim().length > 3) {
          verifyComplaint(complaintSearch.trim())
        } else if (!complaintSearch) {
          setSelectedComplaint(null)
          setComplaintError('')
          lastVerifiedRef.current = ''
        }
      }, 600)
      return () => clearTimeout(timer)
    }
  }, [complaintSearch])

  // Automatically persist form draft to localStorage so background tab switching or reloads retain entered data
  useEffect(() => {
    if (isEditMode) return

    const hasAnyData = !!(
      complaintSearch ||
      selectedComplaint ||
      epcName ||
      epcGstNo ||
      dispatchAddress ||
      customGoogleMapLink ||
      pincode ||
      clientContactNo ||
      receiverName ||
      receiverContactNumber
    )

    if (!hasAnyData) {
      try {
        localStorage.removeItem(DRAFT_STORAGE_KEY)
      } catch (e) {
        // ignore
      }
      return
    }

    const draft: FormDraft = {
      complaintNo: complaintSearch || selectedComplaint?.complaint_no || '',
      selectedComplaint,
      capacityRight,
      serialNoRight,
      correctCapacity,
      correctSerialNo,
      epcName,
      epcGstNo,
      dispatchAddress,
      googleMapLink: customGoogleMapLink,
      isCustomMapLink,
      pincode,
      pincodeId,
      selectedPin,
      clientContactNo,
      receiverName,
      receiverContactNumber,
      typeOfForm,
      verifyGst,
      gstVerified,
      timestamp: Date.now(),
    }

    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft))
    } catch (e) {
      console.error('Failed to save replacement form draft:', e)
    }
  }, [
    isEditMode,
    complaintSearch,
    selectedComplaint,
    capacityRight,
    serialNoRight,
    correctCapacity,
    correctSerialNo,
    epcName,
    epcGstNo,
    dispatchAddress,
    customGoogleMapLink,
    isCustomMapLink,
    pincode,
    pincodeId,
    selectedPin,
    clientContactNo,
    receiverName,
    receiverContactNumber,
    typeOfForm,
    verifyGst,
    gstVerified,
  ])

  // Protect against accidental loss when switching/closing
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isEditMode && (complaintSearch || epcName || clientContactNo || receiverName)) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isEditMode, complaintSearch, epcName, clientContactNo, receiverName])

  const validate = useCallback(() => {
    const newErrors: FormErrors = {}

    if (!selectedComplaint) newErrors.complaintNo = 'Complaint is required'
    if (capacityRight === null) newErrors.capacityRight = 'Please confirm product name'
    if (serialNoRight === null) newErrors.serialNoRight = 'Please confirm serial number'
    if (capacityRight === false && !correctCapacity.trim()) newErrors.correctCapacity = 'Correct product name is required'
    if (serialNoRight === false && !correctSerialNo.trim()) newErrors.correctSerialNo = 'Correct serial number is required'
    if (!epcName.trim()) newErrors.epcName = 'EPC name is required'
    const cleanGst = epcGstNo.trim().toUpperCase()
    if (!cleanGst) {
      newErrors.epcGstNo = 'GST number is required'
    } else if (!GST_FORMAT_REGEX.test(cleanGst)) {
      newErrors.epcGstNo = 'Invalid GST format (e.g. 22AAAAA0000A1Z5)'
    } else if (gstVerifyLoading) {
      newErrors.epcGstNo = 'Please wait for GST verification to complete'
    } else if (gstVerifyError) {
      newErrors.epcGstNo = gstVerifyError
    } else if (!gstVerified && !gstPortalUnavailable) {
      newErrors.epcGstNo = 'Please verify GST number using the search icon'
    }
    if (!receiverName.trim()) newErrors.receiverName = 'Receiver name is required'
    if (!receiverContactNumber.trim() || receiverContactNumber.length !== 10) {
      newErrors.receiverContactNumber = 'Valid contact number is required'
    } else if (!/^[6-9][0-9]{9}$/.test(receiverContactNumber)) {
      newErrors.receiverContactNumber = 'Must start with 6, 7, 8, or 9'
    }
    if (!dispatchAddress.trim()) newErrors.dispatchAddress = 'Dispatch address is required'
    if (!pincode.trim() || pincode.length !== 6) newErrors.pincode = 'Valid pincode is required'
    if (!state) newErrors.state = 'State is required'
    if (!city) newErrors.city = 'City is required'
    if (!clientContactNo.trim() || clientContactNo.length !== 10) {
      newErrors.clientContactNo = 'Valid contact number is required'
    } else if (!/^[6-9][0-9]{9}$/.test(clientContactNo)) {
      newErrors.clientContactNo = 'Must start with 6, 7, 8, or 9'
    }
    if (!typeOfForm) newErrors.typeOfForm = 'Type of form is required'

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }, [
    selectedComplaint,
    capacityRight,
    serialNoRight,
    correctCapacity,
    correctSerialNo,
    epcName,
    epcGstNo,
    receiverName,
    receiverContactNumber,
    dispatchAddress,
    pincode,
    city,
    state,
    clientContactNo,
    typeOfForm,
    gstVerified,
    gstVerifyLoading,
    gstVerifyError,
    gstPortalUnavailable,
  ])

  const resetForm = () => {
    lastVerifiedRef.current = ''
    setComplaintSearch('')
    setSelectedComplaint(null)
    setComplaintError('')
    setCapacityRight(true)
    setSerialNoRight(true)
    setCorrectCapacity('')
    setCorrectSerialNo('')
    setEpcName('')
    setEpcGstNo('')
    setDispatchAddress('')
    setCustomGoogleMapLink('')
    setIsCustomMapLink(false)
    setIsEditingMapLink(false)
    setPincode('')
    setPincodeId(null)
    setSelectedPin(null)
    setClientContactNo('')
    setReceiverName('')
    setReceiverContactNumber('')
    setTypeOfForm('replacement')
    setVerifyGst(true)
    setGstVerified(false)
    setGstVerifyError('')
    setGstVerifiedStatus('')
    setGstPortalUnavailable(false)
    lastVerifiedGstRef.current = ''
    setErrors({})
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
      syncComplaintToUrl(null)
    } catch (e) {
      // ignore
    }
  }

  const handleSubmit = async () => {
    if (!validate()) {
      message.error('Please fix the highlighted errors.')
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        complaint_id: selectedComplaint?.id,
        complaint_number: selectedComplaint?.complaint_no,
        date: formDate.toISOString(),
        capacity: capacityRight === false ? correctCapacity.trim().toUpperCase() : (selectedComplaint?.product_name || selectedComplaint?.capacity),
        product_name: capacityRight === false ? correctCapacity.trim().toUpperCase() : (selectedComplaint?.product_name || selectedComplaint?.capacity),
        serial_no: serialNoRight === false ? correctSerialNo.trim().toUpperCase() : selectedComplaint?.serialNo,
        capacity_right: capacityRight,
        serial_no_right: serialNoRight,
        epc_name: epcName.trim().toUpperCase(),
        epc_gst_no: epcGstNo.trim().toUpperCase(),
        dispatch_address: dispatchAddress.trim().toUpperCase(),
        google_map_link: effectiveGoogleMapLink || null,
        pincode,
        pincode_id: pincodeId,
        state,
        city,
        client_contact_no: clientContactNo,
        reciever_name: receiverName.trim().toUpperCase(),
        reciever_contact_no: receiverContactNumber,
        receiver_name: receiverName.trim().toUpperCase(),
        receiver_contact_no: receiverContactNumber,
        type_of_form: typeOfForm,
        is_form_fill: true,
        status: 'submitted',
        company_id: selectedComplaint?.company_id,
        location_id: selectedComplaint?.location_id,
        fin_year: selectedComplaint?.fin_year,
      }

      if (idQuery) {
        if (recordStatus === 'approved') {
          message.error('Approved replacement requests cannot be edited.')
          return
        }
        await patch(`${UPDATE_REPLACEMENT_DETAIL}/${idQuery}`, payload)
        message.success('Replacement form updated successfully.')
        const userRole = localStorage.getItem('customerRole') || 'customer'
        if (userRole === 'admin') {
          navigate(ROUTES.ADMIN_REPLACEMENT_REQUESTS)
        } else {
          navigate(ROUTES.MY_REPLACEMENTS)
        }
      } else {
        await post(CREATE_REPLACEMENT_DETAIL, payload)
        message.success('Replacement form submitted successfully.')
        resetForm()
      }
    } catch (error: any) {
      console.error('Failed to submit form:', error)
      const errorMsg = error?.response?.data?.message || 'Failed to submit replacement form. Please try again.'
      message.error(errorMsg)
    } finally {
      setSubmitting(false)
    }
  }

  const fieldError = (key: string) =>
    errors[key] ? (
      <span className="mt-1.5 block text-xs font-medium text-red-500">
        {errors[key]}
      </span>
    ) : null

  return (
    <div className="replacement-page bg-[#F1F3FC] min-h-[calc(100vh-72px)] p-6 max-sm:p-4 pb-24 max-sm:pb-20 text-[#374151] font-sans flex flex-col">
      <div className="mx-auto w-full max-w-[1400px] flex flex-col gap-6 flex-1">
        <div className="flex items-center justify-between">
          <h1 className="text-[22px] font-bold text-[#111827] m-0">{isEditMode ? 'Edit Replacement Form' : 'Replacement Form'}</h1>

          <div className="flex items-start gap-3">
            <div className="flex flex-col items-center text-center bg-white border border-gray-200 rounded-[6px] px-4 py-2 min-w-[140px] shadow-sm h-[60px] justify-center">
              <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">DATE</span>
              <span className="text-[13px] font-semibold text-gray-800">{formDate.format('DD MMM YYYY')}</span>
            </div>

            <div className={`flex flex-col items-center text-center bg-white border rounded-[6px] px-3 py-1.5 min-w-[160px] shadow-sm h-[60px] justify-center ${errors.typeOfForm ? 'border-red-400' : 'border-gray-200'}`}>
              <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5">TYPE OF FORM</span>
              <Select
                variant="borderless"
                className="w-full text-center [&_.ant-select-selector]:!p-0 [&_.ant-select-selection-item]:!font-semibold [&_.ant-select-selection-item]:!text-gray-800 [&_.ant-select-selection-item]:!text-[13px] [&_.ant-select-selection-search-input]:!text-center"
                value={typeOfForm ? typeOfForm.toLowerCase() : 'replacement'}
                onChange={(val) => {
                  setTypeOfForm(val)
                  setErrors((prev) => {
                    const next = { ...prev }
                    delete next.typeOfForm
                    return next
                  })
                }}
                options={FORM_TYPE_OPTIONS}
              />
            </div>

            <div className="flex flex-col gap-1 min-w-[220px] max-w-[280px]">
              <div
                className={`flex flex-col items-center text-center bg-white border rounded-[6px] px-3 py-2 w-full shadow-sm h-[60px] justify-center ${errors.complaintNo || complaintError ? 'border-red-400' : 'border-gray-200'}`}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text')?.trim()
                  if (pasted) {
                    e.preventDefault()
                    handleSelectComplaint(pasted)
                  }
                }}
              >
                <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1 flex gap-1 justify-center w-full">COMPLAINT NO <span className="text-red-500">*</span></span>
                <div className="relative w-full flex items-center justify-center">
                  {localStorage.getItem('authToken') ? (
                    <Select
                      showSearch
                      variant="borderless"
                      className="w-full text-center [&_.ant-select-selector]:!p-0 [&_.ant-select-selection-item]:!font-semibold [&_.ant-select-selection-item]:!text-gray-800 [&_.ant-select-selection-item]:!text-[13px] [&_.ant-select-selection-search-input]:!text-center [&_.ant-select-arrow]:!hidden [&_.ant-select-clear]:!hidden"
                      placeholder="Select complaint"
                      value={complaintSearch || undefined}
                      onChange={(val) => handleSelectComplaint(val)}
                      onSearch={(val) => {
                        const trimmed = val ? val.trim() : ''
                        if (trimmed) {
                          handleDropdownSearch(trimmed)
                          if (trimmed.length >= 8 && trimmed.includes('/')) {
                            if (complaintPasteTimerRef.current) clearTimeout(complaintPasteTimerRef.current)
                            complaintPasteTimerRef.current = setTimeout(() => {
                              handleSelectComplaint(trimmed)
                            }, 350)
                          }
                        }
                      }}
                      onInputKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const inputVal = (e.target as HTMLInputElement).value?.trim()
                          if (inputVal) {
                            handleSelectComplaint(inputVal)
                          }
                        }
                      }}
                      onPopupScroll={handlePopupScroll}
                      suffixIcon={null}
                      listHeight={250}
                      popupMatchSelectWidth={false}
                      dropdownStyle={{ minWidth: 220 }}
                      popupClassName="[&_.ant-select-item]:!text-center min-w-[220px]"
                      dropdownClassName="[&_.ant-select-item]:!text-center min-w-[220px]"
                      filterOption={false}
                      options={complaintOptions}
                      loading={fetchingComplaints || verifying}
                      disabled={!!complaintQuery || isEditMode}
                    />
                  ) : (
                    <Input
                      variant="borderless"
                      className="!p-0 !font-semibold text-gray-800 text-[13px] placeholder:font-normal placeholder:text-gray-400 !bg-transparent h-auto leading-tight text-center disabled:!text-gray-800 disabled:!opacity-100 [&_input]:disabled:!text-gray-800"
                      placeholder="Enter complaint number"
                      value={complaintSearch}
                      onChange={(e) => setComplaintSearch(e.target.value)}
                      disabled={!!complaintQuery || isEditMode}
                    />
                  )}

                  {complaintSearch && !complaintQuery && !isEditMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleSelectComplaint(null)
                      }}
                      className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors p-0.5 rounded-full hover:bg-gray-100 flex items-center justify-center cursor-pointer z-10"
                      title="Clear complaint"
                    >
                      <CloseCircleFilled className="text-[14px]" />
                    </button>
                  )}
                </div>
              </div>
              {(errors.complaintNo || complaintError) && (
                <span className="text-[11px] text-red-500 text-center leading-tight mt-0.5">
                  {errors.complaintNo || complaintError}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Box */}
        <div className="rounded-[12px] bg-white shadow-sm border border-gray-100 overflow-hidden">
          <div className="bg-[#FAFAFA] px-6 py-4 border-b border-gray-100 flex items-center gap-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#5C6BC0] text-white">
              <FileTextOutlined className="text-[13px]" />
            </div>
            <h2 className="text-[15px] font-bold text-gray-800">Replacement Details</h2>
          </div>

          <div className="p-6 grid gap-6">
            <div className="grid grid-cols-4 gap-6 max-lg:grid-cols-2 max-sm:grid-cols-1">
              <ReadOnlyField label="Product Name" value={selectedComplaint?.product_name || selectedComplaint?.capacity || 'N/A'} />
              <ReadOnlyField label="Serial no" value={selectedComplaint?.serialNo || 'N/A'} />
              <FormInput
                label="EPC name"
                required
                value={epcName}
                onChange={(val) => {
                  setEpcName(val)
                  if (errors.epcName) {
                    setErrors((prev) => {
                      const next = { ...prev }
                      delete next.epcName
                      return next
                    })
                  }
                }}
                error={errors.epcName}
              />
              <div>
                <FieldLabel label="EPC GST no" required />
                <Input
                  className="h-10 !rounded-lg !border-gray-300 !bg-[#F9FAFB] hover:!border-gray-400 focus:!border-[#5C6BC0] focus:!bg-white text-[13px] uppercase placeholder:normal-case"
                  required
                  value={epcGstNo}
                  onChange={(e) => {
                    const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15)
                    preserveSelectionAndUpdate(e.target, clean, setEpcGstNo)
                    if (clean !== lastVerifiedGstRef.current) {
                      setGstVerified(false)
                      setGstVerifyError('')
                      setGstVerifiedStatus('')
                      setGstPortalUnavailable(false)
                      lastVerifiedGstRef.current = ''
                    }
                    if (errors.epcGstNo) {
                      setErrors((prev) => {
                        const next = { ...prev }
                        delete next.epcGstNo
                        return next
                      })
                    }
                    if (clean.length === 15 && verifyGst && GST_FORMAT_REGEX.test(clean)) {
                      autoVerifyGstIfReady(clean)
                    }
                  }}
                  onPressEnter={() => autoVerifyGstIfReady(epcGstNo, true)}
                  status={errors.epcGstNo ? 'error' : undefined}
                  placeholder="e.g. 22AAAAA0000A1Z5"
                  maxLength={15}
                  disabled={gstVerifyLoading}
                  suffix={
                    <div className="flex items-center gap-1.5">
                      {gstVerified && !gstVerifyLoading && (
                        <CheckCircleFilled
                          className="text-green-600 text-[14px]"
                          title={gstVerifiedStatus ? `GST Verified (${gstVerifiedStatus})` : 'GST Verified'}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => autoVerifyGstIfReady(epcGstNo, true)}
                        disabled={gstVerifyLoading}
                        title="Verify GST number from GST portal"
                        className="flex items-center justify-center text-gray-500 hover:text-[#5C6BC0] disabled:opacity-50 cursor-pointer bg-transparent border-0 p-0"
                      >
                        {gstVerifyLoading ? (
                          <LoadingOutlined spin className="text-[#5C6BC0] text-[14px]" />
                        ) : (
                          <SearchOutlined className="text-[15px]" />
                        )}
                      </button>
                    </div>
                  }
                />
                {errors.epcGstNo && <span className="mt-1 block text-xs text-red-500">{errors.epcGstNo}</span>}
                {gstVerifyLoading && <span className="mt-1 block text-xs text-blue-500">Verifying GST with GST portal...</span>}
                {!errors.epcGstNo && !gstVerifyLoading && gstVerified && (
                  <span className="mt-1 flex items-center gap-1 text-xs text-green-600 font-medium">
                    <CheckCircleFilled className="text-[12px]" />
                    GST Verified{gstVerifiedStatus ? ` (${gstVerifiedStatus})` : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-6 max-lg:grid-cols-2 max-sm:grid-cols-1 items-start">
              <ToggleField
                label="Product Name right?"
                value={capacityRight}
                onChange={(val) => {
                  setCapacityRight(val)
                  if (errors.capacityRight) {
                    setErrors((prev) => {
                      const next = { ...prev }
                      delete next.capacityRight
                      return next
                    })
                  }
                }}
                error={errors.capacityRight}
              />
              <ToggleField
                label="Serial no right?"
                value={serialNoRight}
                onChange={(val) => {
                  setSerialNoRight(val)
                  if (errors.serialNoRight) {
                    setErrors((prev) => {
                      const next = { ...prev }
                      delete next.serialNoRight
                      return next
                    })
                  }
                }}
                error={errors.serialNoRight}
              />
              <FormInput
                label="Client contact no"
                required
                value={clientContactNo}
                onChange={(val) => {
                  const resVal = val.replace(/\D/g, '').slice(0, 10)
                  setClientContactNo(resVal)
                  if (errors.clientContactNo) {
                    setErrors((prev) => {
                      const next = { ...prev }
                      delete next.clientContactNo
                      return next
                    })
                  }
                }}
                error={errors.clientContactNo}
                maxLength={10}
              />
              <div>
                <div className="block text-[12px] font-medium mb-1 h-[18px]"></div>
                <div className="h-10 flex items-center">
                  <Checkbox
                    className="text-[13px] text-gray-700 font-medium"
                    checked={verifyGst}
                    onChange={e => {
                      const checked = e.target.checked
                      setVerifyGst(checked)
                      if (checked && epcGstNo.length === 15) {
                        autoVerifyGstIfReady(epcGstNo, true)
                      }
                    }}
                  >
                    Verify GST?
                  </Checkbox>
                </div>
              </div>
            </div>

            {(capacityRight === false || serialNoRight === false) && (
              <div className="grid grid-cols-4 gap-6 max-lg:grid-cols-2 max-sm:grid-cols-1">
                {capacityRight === false ? (
                  <FormInput
                    label="Correct Product Name"
                    required
                    value={correctCapacity}
                    onChange={(val) => {
                      setCorrectCapacity(val)
                      if (errors.correctCapacity) {
                        setErrors((prev) => {
                          const next = { ...prev }
                          delete next.correctCapacity
                          return next
                        })
                      }
                    }}
                    error={errors.correctCapacity}
                  />
                ) : <div />}
                {serialNoRight === false ? (
                  <FormInput
                    label="Correct Serial No"
                    required
                    value={correctSerialNo}
                    onChange={(val) => {
                      setCorrectSerialNo(val)
                      if (errors.correctSerialNo) {
                        setErrors((prev) => {
                          const next = { ...prev }
                          delete next.correctSerialNo
                          return next
                        })
                      }
                    }}
                    error={errors.correctSerialNo}
                  />
                ) : <div />}
              </div>
            )}

            <div className="grid grid-cols-2 gap-6 max-sm:grid-cols-1">
              <FormInput
                label="Receiver name"
                required
                value={receiverName}
                onChange={(val) => {
                  setReceiverName(val)
                  if (errors.receiverName) {
                    setErrors((prev) => {
                      const next = { ...prev }
                      delete next.receiverName
                      return next
                    })
                  }
                }}
                error={errors.receiverName}
                placeholder="Enter receiver name"
              />
              <FormInput
                label="Receiver contact number"
                required
                maxLength={10}
                value={receiverContactNumber}
                onChange={(val) => {
                  const resVal = val.replace(/\D/g, '').slice(0, 10)
                  setReceiverContactNumber(resVal)
                  if (errors.receiverContactNumber) {
                    setErrors((prev) => {
                      const next = { ...prev }
                      delete next.receiverContactNumber
                      return next
                    })
                  }
                }}
                error={errors.receiverContactNumber}
                placeholder="Enter 10-digit contact number"
              />
            </div>

            <div className="grid grid-cols-3 gap-6 max-lg:grid-cols-2 max-sm:grid-cols-1">
              <div>
                <FieldLabel label="Pincode" required />
                <Select
                  showSearch
                  placeholder="Pincode"
                  className="w-full h-10 [&_.ant-select-selector]:!rounded-lg [&_.ant-select-selector]:!bg-[#F9FAFB] hover:[&_.ant-select-selector]:!border-gray-400 [&_.ant-select-selector]:!border-gray-300 [&_.ant-select-selector]:!h-10 [&_.ant-select-selection-item]:!leading-[38px] text-[13px]"
                  value={pincodeId || undefined}
                  onChange={(val) => {
                    const pin = pincodes.find(p => p.id === val)
                    if (pin) {
                      setPincodeId(pin.id)
                      setPincode(String(pin.pinCode || pin.pin_name || ''))
                      setSelectedPin(pin)
                      if (errors.pincode) {
                        setErrors((prev) => {
                          const next = { ...prev }
                          delete next.pincode
                          return next
                        })
                      }
                    }
                  }}
                  onInputKeyDown={(e) => {
                    const key = e.key
                    if (
                      !/^[0-9]$/.test(key) &&
                      key !== 'Backspace' &&
                      key !== 'Delete' &&
                      key !== 'ArrowLeft' &&
                      key !== 'ArrowRight' &&
                      key !== 'Tab' &&
                      key !== 'Enter'
                    ) {
                      e.preventDefault()
                    }
                  }}
                  onSearch={(val) => {
                    const digits = val.replace(/\D/g, '')
                    handlePincodeSearch(digits)
                  }}
                  onPopupScroll={handlePincodePopupScroll}
                  filterOption={false}
                  loading={fetchingPincodes}
                  status={errors.pincode ? 'error' : undefined}
                  options={pincodeOptions}
                />
                {fieldError('pincode')}
              </div>
              <ReadOnlyField label="City" value={city || ''} />
              <ReadOnlyField label="State" value={state || ''} />
            </div>

            <div className="grid grid-cols-2 gap-6 max-sm:grid-cols-1 items-start">
              <div>
                <FieldLabel label="Dispatch address" required />
                <TextArea
                  rows={3}
                  className="!border-gray-300 !rounded-lg !bg-[#F9FAFB] hover:!border-gray-400 focus:!border-[#5C6BC0] focus:!bg-white text-[13px]"
                  placeholder="Enter full dispatch address"
                  value={dispatchAddress}
                  onChange={(e) => {
                    preserveSelectionAndUpdate(e.target, e.target.value.toUpperCase(), setDispatchAddress)
                    if (errors.dispatchAddress) {
                      setErrors((prev) => {
                        const next = { ...prev }
                        delete next.dispatchAddress
                        return next
                      })
                    }
                  }}
                  status={errors.dispatchAddress ? 'error' : undefined}
                />
                {fieldError('dispatchAddress')}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-[12px] font-medium text-gray-500 flex items-center gap-1.5">
                    <EnvironmentOutlined className="text-[#5C6BC0]" />
                    Google Map Location Link
                  </label>
                  <div className="flex items-center gap-2">
                    {isCustomMapLink && autoGoogleMapLink && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomMapLink(false)
                          setCustomGoogleMapLink('')
                          setIsEditingMapLink(false)
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 hover:text-[#5C6BC0]"
                      >
                        <ReloadOutlined />
                        Use Auto Link
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!isEditingMapLink && !isCustomMapLink) {
                          setCustomGoogleMapLink(effectiveGoogleMapLink)
                        }
                        setIsEditingMapLink((prev) => !prev)
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5C6BC0] hover:text-[#4F5B93]"
                    >
                      <EditOutlined />
                      {isEditingMapLink ? 'Done' : 'Edit Link'}
                    </button>
                  </div>
                </div>

                {isEditingMapLink ? (
                  <div className="rounded-lg border border-gray-300 bg-[#F9FAFB] p-2.5 min-h-[76px] flex flex-col justify-between gap-2">
                    <Input
                      className="h-9 !rounded-md !border-gray-300 !bg-white focus:!border-[#5C6BC0] text-[13px]"
                      placeholder="Paste custom Google Maps link (e.g. https://maps.app.goo.gl/...)"
                      value={customGoogleMapLink}
                      onChange={(e) => {
                        setCustomGoogleMapLink(e.target.value)
                        setIsCustomMapLink(true)
                      }}
                    />
                    <span className="text-[11px] text-gray-400">
                      Paste a specific Google Maps pin link or click &quot;Use Auto Link&quot; to generate from address.
                    </span>
                  </div>
                ) : (
                  <div className="rounded-lg border border-gray-300 bg-[#F9FAFB] p-3 min-h-[76px] flex flex-col justify-between gap-2">
                    {effectiveGoogleMapLink ? (
                      <>
                        <a
                          href={effectiveGoogleMapLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[12.5px] font-medium text-[#0B63CE] hover:text-[#084C9E] underline break-all line-clamp-2 flex items-start gap-1.5"
                          title="Open location in Google Maps"
                        >
                          <EnvironmentOutlined className="mt-0.5 shrink-0" />
                          <span>{effectiveGoogleMapLink}</span>
                        </a>
                        <div className="flex items-center justify-end gap-3 pt-1 border-t border-gray-200/80">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(effectiveGoogleMapLink)
                              message.success('Google Map link copied!')
                            }}
                            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-gray-600 hover:text-gray-900"
                          >
                            <CopyOutlined />
                            Copy Link
                          </button>
                          <a
                            href={effectiveGoogleMapLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#5C6BC0] hover:text-[#4F5B93]"
                          >
                            <ExportOutlined />
                            Open in Google Maps
                          </a>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center justify-center h-full min-h-[52px] text-[12.5px] text-gray-400 text-center">
                        Enter dispatch address on the left to automatically generate the Google Map link.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

          </div>
        </div>
      </div>

      {/* Sticky Bottom Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-[40] border-t border-gray-200 bg-white px-6 py-4 max-sm:px-4 shadow-[0_-4px_10px_rgba(0,0,0,0.05)]">
        <div className="w-full flex justify-end">
          <Button
            buttonVariant="primary"
            isLoading={submitting}
            onClick={handleSubmit}
            disabled={!selectedComplaint || !!complaintError || loadingRecord}
            className="!h-10 !rounded-lg !border-0 !bg-[#5C6BC0] !px-8 !font-semibold !text-white hover:!bg-[#4F5B93] disabled:!bg-[#9CA3AF] disabled:!cursor-not-allowed disabled:!opacity-70"
          >
            {isEditMode ? (submitting ? 'Updating...' : 'Update Form') : (submitting ? 'Submitting...' : 'Submit Form')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function FieldLabel({ label, required }: { label: string; required?: boolean }) {
  return (
    <label className="mb-2 block text-[12px] font-medium text-gray-500">
      {label}
      {required && <span className="ml-1 text-red-400">*</span>}
    </label>
  )
}

function preserveSelectionAndUpdate(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string,
  onUpdate: (value: string) => void
) {
  const start = el.selectionStart
  const end = el.selectionEnd
  const removedChars = Math.max(0, el.value.length - nextValue.length)
  onUpdate(nextValue)
  requestAnimationFrame(() => {
    if (document.activeElement === el && start !== null && end !== null) {
      const clampedStart = Math.max(0, Math.min(start - removedChars, nextValue.length))
      const clampedEnd = Math.max(0, Math.min(end - removedChars, nextValue.length))
      el.setSelectionRange(clampedStart, clampedEnd)
    }
  })
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <FieldLabel label={label} />
      <div className="flex h-10 items-center rounded-lg border border-gray-300 bg-[#F9FAFB] px-3 text-[13px] font-medium text-gray-700 uppercase">
        {value}
      </div>
    </div>
  )
}

function FormInput({
  label,
  required,
  value,
  onChange,
  error,
  placeholder,
  maxLength,
  uppercase = true,
}: {
  label: string
  required?: boolean
  value: string
  onChange: (value: string) => void
  error?: string
  placeholder?: string
  maxLength?: number
  uppercase?: boolean
}) {
  return (
    <div>
      <FieldLabel label={label} required={required} />
      <Input
        maxLength={maxLength}
        className={`h-10 !rounded-lg !border-gray-300 !bg-[#F9FAFB] hover:!border-gray-400 focus:!border-[#5C6BC0] focus:!bg-white text-[13px] ${uppercase ? 'uppercase placeholder:normal-case' : ''}`}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          const nextValue = uppercase ? e.target.value.toUpperCase() : e.target.value
          preserveSelectionAndUpdate(e.target, nextValue, onChange)
        }}
        status={error ? 'error' : undefined}
      />
      {error && <span className="mt-1 block text-xs text-red-500">{error}</span>}
    </div>
  )
}

function YesNoToggle({ value, onChange }: { value?: 'Yes' | 'No'; onChange: (v: 'Yes' | 'No') => void }) {
  return (
    <div className="flex w-full max-w-[200px] h-[42px] rounded-[10px] bg-[#F3F4F6] p-[4px] border border-gray-200">
      <button
        type="button"
        onClick={() => onChange('Yes')}
        className={`flex-1 flex items-center justify-center gap-2 rounded-[6px] text-[13px] font-medium transition-all duration-200 ${value === 'Yes' ? 'bg-green-500 text-white shadow-md' : 'text-gray-500 hover:text-gray-700'
          }`}
      >
        <CheckCircleOutlined className="text-[14px]" />
        Yes
      </button>
      <button
        type="button"
        onClick={() => onChange('No')}
        className={`flex-1 flex items-center justify-center gap-2 rounded-[6px] text-[13px] font-medium transition-all duration-200 ${value === 'No' ? 'bg-red-500 text-white shadow-md' : 'text-gray-500 hover:text-gray-700'
          }`}
      >
        <CloseCircleOutlined className="text-[14px]" />
        No
      </button>
    </div>
  )
}

function ToggleField({ label, value, onChange, error }: { label: string, value: boolean | null, onChange: (v: boolean) => void, error?: string }) {
  return (
    <div>
      <FieldLabel label={label} required />
      <YesNoToggle value={value === true ? 'Yes' : value === false ? 'No' : undefined} onChange={(v) => onChange(v === 'Yes')} />
      {error && <span className="mt-1 block text-xs text-red-500">{error}</span>}
    </div>
  )
}

export default ReplacementPage
