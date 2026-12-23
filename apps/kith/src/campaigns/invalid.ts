/** A campaign that can't be saved as asked, and why, in words for whoever asked. */
export class InvalidCampaign extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidCampaign'
  }
}
