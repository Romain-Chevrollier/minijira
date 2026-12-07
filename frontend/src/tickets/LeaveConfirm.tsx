interface LeaveConfirmProps {
  /** Nom du groupe pour les lecteurs d'écran : « Abandonner les modifications ». */
  label: string
  /** Question affichée : « Abandonner tes modifications ? ». */
  question: string
  /** Bouton qui garde la saisie : « Continuer la modification ». */
  stayLabel: string
  onStay: () => void
  onLeave: () => void
}

/**
 * Question posée quand on ferme la popup avec une saisie non enregistrée
 * (voir useConfirmLeave) : continuer la saisie, ou l'abandonner et fermer.
 */
export function LeaveConfirm({ label, question, stayLabel, onStay, onLeave }: LeaveConfirmProps) {
  return (
    <div className="discard-confirm" role="group" aria-label={label}>
      <p>{question}</p>
      <div className="form-actions">
        {/* Le focus va sur « Continuer » : Entrée par réflexe ne perd rien */}
        <button type="button" className="button-secondary" onClick={onStay} autoFocus>
          {stayLabel}
        </button>
        <button type="button" className="button-danger" onClick={onLeave}>
          Abandonner
        </button>
      </div>
    </div>
  )
}
