from fastapi.testclient import TestClient

from register_app import create_app as create_register_app
from verify_app import create_app as create_verify_app


def test_register_health_endpoints():
    client = TestClient(create_register_app())
    health = client.get("/health")
    ready = client.get("/health/ready")
    assert health.status_code == 200
    assert ready.status_code == 200
    assert health.json().get("service") == "register"
    assert ready.json().get("status") == "ready"


def test_verify_health_endpoints():
    client = TestClient(create_verify_app())
    health = client.get("/health")
    ready = client.get("/health/ready")
    assert health.status_code == 200
    assert ready.status_code == 200
    assert health.json().get("service") == "verify"
    assert ready.json().get("status") == "ready"


def test_register_rejects_invalid_payload():
    client = TestClient(create_register_app())
    response = client.post(
        "/api/register",
        json={"user_name": "", "facial_captures": []},
    )
    assert response.status_code in {400, 422}

