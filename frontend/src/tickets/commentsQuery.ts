import { queryOptions } from '@tanstack/react-query'

import { fetchComments } from '../api/comments'

/**
 * Lecture des commentaires d'un ticket, partagée par la section des commentaires et
 * la question de suppression du ticket (qui annonce leur nombre).
 * Rangés sous le ticket : recharger ['tickets'] recharge aussi ses commentaires.
 */
export function commentsQuery(ticketId: number) {
  return queryOptions({
    queryKey: ['tickets', ticketId, 'comments'],
    queryFn: () => fetchComments(ticketId),
  })
}
