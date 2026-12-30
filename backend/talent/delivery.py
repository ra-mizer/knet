"""Sends talent texts as Slack direct messages, using the bot in notifications.slack.

Each recipient's result is saved, so the Director can see who didn't get it."""

import logging

from notifications import slack

from .models import TalentMessageRecipient

logger = logging.getLogger(__name__)

Status = TalentMessageRecipient.SlackStatus


def send(message):
    """Queues a saved message for delivery once the transaction commits."""
    if not slack.is_enabled():
        message.recipients.update(slack_status=Status.UNAVAILABLE)
        return
    slack._dispatch(_deliver, message.pk)


def _text(message):
    lines = [f":speech_balloon: {slack.escape(message.body)}"]
    if message.sent_by:
        lines.append(f"From {slack.escape(message.sent_by.get_full_name())}")
    lines.append(slack.app_link("/talent/messages", "Open your Talent Portal"))
    return "\n".join(lines)


def _deliver(message_id):
    from .models import TalentMessage

    message = TalentMessage.objects.select_related("sent_by").get(pk=message_id)
    text = _text(message)
    for recipient in message.recipients.filter(slack_status=Status.PENDING).select_related("influencer__user"):
        try:
            status = _deliver_to(recipient.influencer, text)
        except Exception:
            # One failure doesn't stop the rest.
            logger.exception("Talent text %s to %s failed", message_id, recipient.influencer)
            status = Status.FAILED
        recipient.slack_status = status
        recipient.save(update_fields=["slack_status"])


def _deliver_to(influencer, text):
    """Finds the person on Slack by their portal login's email, or their roster
    email if they have no login yet."""
    user = influencer.user if influencer.user and influencer.user.is_active else None
    if user and not user.slack_notifications:
        return Status.MUTED
    slack_id = user.slack_user_id if user else ""
    if not slack_id:
        email = user.email if user else influencer.email
        slack_id = slack.lookup_user_id(email) if email else None
        if not slack_id:
            return Status.NOT_FOUND
        if user:
            user.slack_user_id = slack_id
            user.save(update_fields=["slack_user_id"])
    slack.post_message(slack_id, text)
    return Status.SENT
