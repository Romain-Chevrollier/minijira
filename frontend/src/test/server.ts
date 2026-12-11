import { vi } from 'vitest'

import type { Comment } from '../api/comments'
import type { Project } from '../api/projects'
import { SEARCH_LIMIT, SEARCH_MIN_LENGTH } from '../api/tickets'
import type { Ticket, TicketCreatePayload, TicketUpdate } from '../api/tickets'
import { PROJECTS } from './fixtures'
import { jsonResponse } from './render'

/**
 * Faux serveur pour les tests : remplace fetch et garde projets et tickets en mémoire.
 * Répond comme l'API, avec les mêmes refus, à GET/POST /api/projects,
 * PATCH/DELETE /api/projects/:id, GET/POST /api/tickets, GET/PATCH/DELETE
 * /api/tickets/:id (PATCH avec project_id : déplacement), GET /api/tickets/search,
 * GET/POST /api/tickets/:id/comments et PATCH/DELETE /api/comments/:id.
 */
export function mockServer(
  initialTickets: Ticket[] = [],
  initialProjects: Project[] = PROJECTS,
  initialComments: Comment[] = [],
) {
  let tickets = initialTickets.map((ticket) => ({ ...ticket }))
  let projects = initialProjects.map((project) => ({ ...project }))
  let comments = initialComments.map((comment) => ({ ...comment }))

  /** Projets avec leur nombre de tickets du moment, comme GET /api/projects. */
  const projectsWithCounts = () =>
    projects.map((project) => ({
      ...project,
      ticket_count: tickets.filter((t) => t.project.id === project.id).length,
    }))

  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'

    if (url === '/api/projects') {
      if (method === 'POST') {
        const { name, key } = JSON.parse(String(init?.body)) as { name: string; key: string }
        if (projects.some((p) => p.key === key)) {
          return jsonResponse(
            { detail: `La clé ${key} est déjà utilisée par un autre projet` },
            409,
          )
        }
        const project: Project = {
          id: Math.max(0, ...projects.map((p) => p.id)) + 1,
          name,
          key,
          created_at: '2026-11-20T12:00:00Z',
          ticket_count: 0,
        }
        projects = [...projects, project]
        return jsonResponse(project, 201)
      }
      return jsonResponse(projectsWithCounts())
    }

    const projectMatch = /^\/api\/projects\/(\d+)$/.exec(url)
    if (projectMatch) {
      const project = projectsWithCounts().find((p) => p.id === Number(projectMatch[1]))
      if (!project) {
        return jsonResponse({ detail: 'Projet introuvable' }, 404)
      }
      if (method === 'DELETE') {
        if (project.ticket_count > 0) {
          return jsonResponse(
            { detail: `Le projet ${project.key} contient ${project.ticket_count} tickets` },
            409,
          )
        }
        if (projects.length === 1) {
          return jsonResponse({ detail: 'Impossible de supprimer le dernier projet' }, 409)
        }
        projects = projects.filter((p) => p.id !== project.id)
        return new Response(null, { status: 204 })
      }
      // PATCH : seul le nom change, y compris dans les tickets du projet
      const { name } = JSON.parse(String(init?.body)) as { name: string }
      projects = projects.map((p) => (p.id === project.id ? { ...p, name } : p))
      tickets = tickets.map((t) =>
        t.project.id === project.id ? { ...t, project: { ...t.project, name } } : t,
      )
      return jsonResponse({ ...project, name })
    }

    if (url === '/api/tickets') {
      if (method === 'POST') {
        const { project_id, ...payload } = JSON.parse(String(init?.body)) as TicketCreatePayload
        const project = projects.find((p) => p.id === project_id)
        if (!project) {
          return jsonResponse({ detail: `Le projet ${project_id} n'existe pas` }, 422)
        }
        const number = tickets.filter((t) => t.project.id === project.id).length + 1
        const ticket: Ticket = {
          ...payload,
          id: Math.max(0, ...tickets.map((t) => t.id)) + 1,
          number,
          key: `${project.key}-${number}`,
          project: { id: project.id, key: project.key, name: project.name },
          status: 'todo',
          created_at: '2026-11-19T12:00:00Z',
        }
        tickets = [ticket, ...tickets]
        return jsonResponse(ticket, 201)
      }
      return jsonResponse(tickets)
    }

    if (url.startsWith('/api/tickets/search?')) {
      const text = (new URLSearchParams(url.split('?')[1]).get('q') ?? '').trim()
      if (text.length < SEARCH_MIN_LENGTH) {
        return jsonResponse({ detail: 'Tapez au moins 2 caractères pour chercher' }, 422)
      }
      // Sans majuscules ni accents : « ete » trouve « Été »
      const simplify = (value: string) =>
        value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
      const wanted = simplify(text)
      const found = tickets
        .filter((t) =>
          [t.key, t.title, t.description ?? ''].some((field) => simplify(field).includes(wanted)),
        )
        // Clé exacte en premier, puis du plus récent au plus ancien, comme l'API
        .sort(
          (a, b) =>
            Number(simplify(b.key) === wanted) - Number(simplify(a.key) === wanted) ||
            b.created_at.localeCompare(a.created_at) ||
            b.id - a.id,
        )
      return jsonResponse(found.slice(0, SEARCH_LIMIT))
    }

    const commentsMatch = /^\/api\/tickets\/(\d+)\/comments$/.exec(url)
    if (commentsMatch) {
      const ticketId = Number(commentsMatch[1])
      if (!tickets.some((t) => t.id === ticketId)) {
        return jsonResponse({ detail: 'Ticket introuvable' }, 404)
      }
      if (method === 'POST') {
        const body = (JSON.parse(String(init?.body)) as { body: string }).body.trim()
        if (body === '') {
          return jsonResponse({ detail: [{ msg: 'texte vide' }] }, 422)
        }
        const comment: Comment = {
          id: Math.max(0, ...comments.map((c) => c.id)) + 1,
          ticket_id: ticketId,
          body,
          created_at: '2026-12-07T12:00:00Z',
          updated_at: null,
        }
        comments = [...comments, comment]
        return jsonResponse(comment, 201)
      }
      // Du plus récent au plus ancien, comme l'API
      return jsonResponse(
        comments.filter((c) => c.ticket_id === ticketId).sort((a, b) => b.id - a.id),
      )
    }

    const commentMatch = /^\/api\/comments\/(\d+)$/.exec(url)
    if (commentMatch) {
      const comment = comments.find((c) => c.id === Number(commentMatch[1]))
      if (!comment) {
        return jsonResponse({ detail: 'Commentaire introuvable' }, 404)
      }
      if (method === 'DELETE') {
        comments = comments.filter((c) => c.id !== comment.id)
        return new Response(null, { status: 204 })
      }
      const body = (JSON.parse(String(init?.body)) as { body: string }).body.trim()
      if (body === '') {
        return jsonResponse({ detail: [{ msg: 'texte vide' }] }, 422)
      }
      Object.assign(comment, { body, updated_at: '2026-12-07T13:00:00Z' })
      return jsonResponse(comment)
    }

    const match = /^\/api\/tickets\/(\d+)$/.exec(url)
    const ticket = match && tickets.find((t) => t.id === Number(match[1]))
    if (!ticket) {
      return jsonResponse({ detail: 'Ticket introuvable' }, 404)
    }
    if (method === 'DELETE') {
      tickets = tickets.filter((t) => t.id !== ticket.id)
      // Les commentaires partent avec leur ticket
      comments = comments.filter((c) => c.ticket_id !== ticket.id)
      return new Response(null, { status: 204 })
    }
    if (method === 'PATCH') {
      const { project_id, ...changes } = JSON.parse(String(init?.body)) as TicketUpdate
      // Déplacement : vérifié avant toute modification, numéro suivant du projet
      if (project_id !== undefined && project_id !== ticket.project.id) {
        const project = projects.find((p) => p.id === project_id)
        if (!project) {
          return jsonResponse({ detail: `Le projet ${project_id} n'existe pas` }, 422)
        }
        const number = tickets.filter((t) => t.project.id === project.id).length + 1
        Object.assign(ticket, {
          number,
          key: `${project.key}-${number}`,
          project: { id: project.id, key: project.key, name: project.name },
        })
      }
      Object.assign(ticket, changes)
    }
    return jsonResponse(ticket)
  })

  vi.stubGlobal('fetch', fetchMock)

  return {
    fetchMock,
    /** Adresses appelées avec cette méthode (DELETE...). */
    urlsCalled: (wanted: string) =>
      fetchMock.mock.calls
        .filter(([, init]) => (init?.method ?? 'GET') === wanted)
        .map(([input]) => String(input)),
    /** Corps JSON des requêtes envoyées avec cette méthode (POST, PATCH...). */
    bodiesSent: (wanted: string) =>
      fetchMock.mock.calls
        .filter(([, init]) => init?.method === wanted)
        .map(([, init]) => JSON.parse(String(init?.body)) as unknown),
  }
}
