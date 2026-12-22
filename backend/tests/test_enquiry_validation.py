from app.core.enquiry_validation import validate_public_inquiry_lead


def test_rejects_absurd_phone_digit_count():
    err = validate_public_inquiry_lead(
        name="Test User",
        phone="9" * 40,
        email="a@example.com",
        message="Need tax consultation help please",
    )
    assert err is not None
    assert "phone" in err.lower()


def test_requires_message_min_length():
    err = validate_public_inquiry_lead(
        name="Test User",
        phone="9876543210",
        email="a@example.com",
        message="Too short",
    )
    assert err is not None
    assert "inquiry" in err.lower()


def test_accepts_valid_lead():
    assert (
        validate_public_inquiry_lead(
            name="Test User",
            phone="+91 98765 43210",
            email="visitor@example.com",
            message="I need help with ITR filing this year.",
        )
        is None
    )