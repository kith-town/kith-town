import { useState } from 'react'
import { useCatalogEdit, type CatalogEntry } from '../api.ts'
import { Button } from '@kithtown/ui/react/button'
import { SubmitButton } from './SubmitButton.tsx'
import { Failed } from './Notice.tsx'

/** An organiser's edit of a game's catalog card: its kind. Its summary and cover are kept in the words table. */
export function CatalogEditor({ game, done }: { game: CatalogEntry; done: () => void }) {
  const edit = useCatalogEdit(game)
  const [category, setCategory] = useState(game.category)
  return (
    <form
      className="stack"
      onSubmit={event => {
        event.preventDefault()
        edit.mutate({ category }, { onSuccess: done })
      }}
    >
      <div className="field">
        <label htmlFor={`cat-${game.id}`}>Kind</label>
        <select
          id={`cat-${game.id}`}
          value={category}
          onChange={e => setCategory(e.target.value as CatalogEntry['category'])}
        >
          <option value="ttrpg">TTRPG</option>
          <option value="board">Board game</option>
        </select>
      </div>
      {edit.error ? <Failed>{edit.error.message}</Failed> : null}
      <div className="row">
        <SubmitButton variant="primary" sending={edit.isPending}>
          Save
        </SubmitButton>
        <Button onClick={done}>Cancel</Button>
      </div>
    </form>
  )
}
