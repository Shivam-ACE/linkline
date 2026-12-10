from pydantic import BaseModel, EmailStr, Field
from datetime import datetime
from typing import Literal

class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    
class UserResponse(BaseModel):
    id: int
    email: EmailStr
    created_at: datetime

class ProfileResponse(UserResponse):
    google_connected: bool

class PasswordResetRequest(BaseModel):
    email: EmailStr

class PasswordResetConfirmation(BaseModel):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    password: str = Field(min_length=8)

class GooglePasswordConfirmation(BaseModel):
    challenge: str = Field(min_length=1, max_length=2048)
    password: str = Field(min_length=8)

class GoogleCallbackRequest(BaseModel):
    code: str = Field(min_length=1, max_length=2048)
    state: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    flow_token: str = Field(min_length=1, max_length=2048)

class GoogleFlowResponse(BaseModel):
    authorization_url: str
    state: str
    flow_token: str

class GooglePasswordAction(BaseModel):
    action: Literal["link_google", "set_password"]
    email: EmailStr
    challenge: str

class GoogleStatusResponse(BaseModel):
    enabled: bool
    
class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
