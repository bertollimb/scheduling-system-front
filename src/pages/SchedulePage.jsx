import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import {
  listSchedulings,
  listSchedulingsWithTotal,
  cancelScheduling,
  completeEvaluation,
  isActiveStatus,
} from '../api/schedulings'
import { listClients } from '../api/clients'
import { listServices } from '../api/services'
import DatePicker from '../components/ui/DatePicker'

function formatTime(isoString) {
  return new Date(isoString).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

const statusBadges = {
  confirmed: { label: 'Confirmed', className: 'bg-blue-50 text-blue-700' },
  completed: { label: 'Completed', className: 'bg-green-50 text-green-700' },
  cancelled: { label: 'Cancelled', className: 'bg-red-50 text-red-600' },
}

function StatusBadge({ status }) {
  const badge = statusBadges[status] ?? {
    label: status,
    className: 'bg-gray-100 text-gray-600',
  }
  return (
    <span
      className={`rounded px-2 py-0.5 text-xs font-medium capitalize ${badge.className}`}
    >
      {badge.label}
    </span>
  )
}

function SchedulePage() {
  const navigate = useNavigate()

  const [selectedDate, setSelectedDate] = useState(new Date())
  const [schedulings, setSchedulings] = useState([])
  const [totalCount, setTotalCount] = useState(null)
  const [clientsById, setClientsById] = useState({})
  const [servicesById, setServicesById] = useState({})
  const [highlightedDates, setHighlightedDates] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  const [completingId, setCompletingId] = useState(null)
  const [completionHours, setCompletionHours] = useState('')
  const [completionMinutes, setCompletionMinutes] = useState('')

  useEffect(() => {
    loadInitialData()
  }, [])

  useEffect(() => {
    loadSchedulings()
  }, [selectedDate])

  async function loadInitialData() {
    try {
      const [clients, services] = await Promise.all([
        listClients(),
        listServices(),
      ])
      setClientsById(Object.fromEntries(clients.map((c) => [c.id, c])))
      setServicesById(Object.fromEntries(services.map((s) => [s.id, s])))
      await loadHighlightedDates()
    } catch {
      setError('Failed to load clients or services')
    }
  }

  async function loadHighlightedDates() {
    // No date-range filter on the API, so we fetch all schedulings once
    // and derive which calendar days have at least one confirmed (or
    // completed) scheduling. Fine at this project's scale; would need a
    // proper date-range endpoint if the dataset grew significantly.
    try {
      const all = await listSchedulings()
      const dates = all
        .filter((s) => isActiveStatus(s.status))
        .map((s) => s.start_time.split('T')[0])
      setHighlightedDates([...new Set(dates)])
    } catch {
      // non-critical: highlighting just won't show if this fails
    }
  }

  async function loadSchedulings() {
    setIsLoading(true)
    try {
      const dateParam = format(selectedDate, 'yyyy-MM-dd')
      const { items, total } = await listSchedulingsWithTotal(dateParam)
      setSchedulings(items)
      setTotalCount(total)
    } catch {
      setError('Failed to load schedulings')
    } finally {
      setIsLoading(false)
    }
  }

  async function handleCancel(schedulingId) {
    if (!confirm('Cancel this scheduling?')) return

    try {
      await cancelScheduling(schedulingId)
      await loadSchedulings()
      await loadHighlightedDates()
    } catch {
      setError('Failed to cancel (must be at least 24h before start time)')
    }
  }

  function handleStartComplete(schedulingId) {
    setCompletingId(schedulingId)
    setCompletionHours('')
    setCompletionMinutes('')
    setError('')
  }

  function handleCancelComplete() {
    setCompletingId(null)
    setCompletionHours('')
    setCompletionMinutes('')
  }

  async function handleSubmitComplete(schedulingId) {
    const hours = Number(completionHours) || 0
    const minutes = Number(completionMinutes) || 0
    const totalMinutes = hours * 60 + minutes

    if (totalMinutes < 300 || totalMinutes > 480) {
      setError('Estimated duration must be between 5 and 8 hours')
      return
    }

    setError('')

    try {
      await completeEvaluation(schedulingId, totalMinutes)
      setCompletingId(null)
      await loadSchedulings()
    } catch (err) {
      setError(
        err.response?.data?.detail ?? 'Failed to complete evaluation'
      )
    }
  }

  function clientName(clientId) {
    const client = clientsById[clientId]
    return client ? `${client.first_name} ${client.last_name}` : `#${clientId}`
  }

  function serviceName(serviceId) {
    return servicesById[serviceId]?.name ?? `#${serviceId}`
  }

  return (
    <div className="p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-800">Schedule</h1>
        <button
          onClick={() => navigate('/schedulings/new')}
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          + New Scheduling
        </button>
      </div>

      <div className="mb-6 flex justify-center">
        <DatePicker
          inline
          selected={selectedDate}
          onSelect={setSelectedDate}
          highlightedDates={highlightedDates}
        />
      </div>

      <div className="mx-auto max-w-3xl">
        <h2 className="mb-4 text-lg font-semibold text-gray-700">
          Schedulings for {format(selectedDate, 'dd/MM/yyyy')}
        </h2>

        {error && (
          <p className="mb-4 rounded bg-red-50 p-2 text-sm text-red-600">
            {error}
          </p>
        )}

        {!isLoading && totalCount !== null && totalCount > schedulings.length && (
          <p className="mb-2 text-sm text-gray-500">
            Showing {schedulings.length} of {totalCount}
          </p>
        )}

        {isLoading ? (
          <p className="text-gray-500">Loading...</p>
        ) : schedulings.length === 0 ? (
          <p className="text-gray-500">No schedulings for this day.</p>
        ) : (
          <table className="w-full overflow-hidden rounded-lg bg-white shadow">
            <thead className="bg-gray-50 text-left text-sm text-gray-600">
              <tr>
                <th className="p-3">Time</th>
                <th className="p-3">Client</th>
                <th className="p-3">Service</th>
                <th className="p-3">Type</th>
                <th className="p-3">Status</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {schedulings.map((scheduling) => {
                const needsCompletion =
                  scheduling.type === 'evaluation' &&
                  isActiveStatus(scheduling.status) &&
                  scheduling.estimated_duration_minutes === null

                return (
                  <tr key={scheduling.id} className="border-t border-gray-100">
                    <td className="p-3">
                      {formatTime(scheduling.start_time)} -{' '}
                      {formatTime(scheduling.end_time)}
                    </td>
                    <td className="p-3">{clientName(scheduling.client_id)}</td>
                    <td className="p-3">{serviceName(scheduling.service_id)}</td>
                    <td className="p-3 capitalize">{scheduling.type}</td>
                    <td className="p-3">
                      <StatusBadge status={scheduling.status} />
                    </td>
                    <td className="p-3">
                      {completingId === scheduling.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            value={completionHours}
                            onChange={(e) => setCompletionHours(e.target.value)}
                            type="number"
                            min="0"
                            placeholder="h"
                            className="w-12 rounded border border-gray-300 px-1 py-1 text-sm"
                          />
                          <span className="text-xs text-gray-500">h</span>
                          <input
                            value={completionMinutes}
                            onChange={(e) => setCompletionMinutes(e.target.value)}
                            type="number"
                            min="0"
                            max="59"
                            placeholder="min"
                            className="w-12 rounded border border-gray-300 px-1 py-1 text-sm"
                          />
                          <span className="text-xs text-gray-500">min</span>
                          <button
                            onClick={() => handleSubmitComplete(scheduling.id)}
                            className="text-sm text-blue-600 hover:underline"
                          >
                            Save
                          </button>
                          <button
                            onClick={handleCancelComplete}
                            className="text-sm text-gray-500 hover:underline"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3">
                          {needsCompletion && (
                            <button
                              onClick={() => handleStartComplete(scheduling.id)}
                              className="text-sm text-blue-600 hover:underline"
                            >
                              Complete evaluation
                            </button>
                          )}
                          {isActiveStatus(scheduling.status) && (
                            <button
                              onClick={() => handleCancel(scheduling.id)}
                              className="text-sm text-red-600 hover:underline"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

export default SchedulePage