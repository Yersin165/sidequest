#!/usr/bin/env python3
"""Sidequest JSON API. Uses only the Python standard library and SQLite."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlparse
from urllib.parse import parse_qs, urlencode
import base64
import hashlib
import hmac
import json
import math
import mimetypes
import os
import re
import secrets
import sqlite3
import smtplib
import threading
import urllib.error
import urllib.request
from email.message import EmailMessage
import time

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get('SIDEQUEST_DB', ROOT / 'data' / 'sidequest.sqlite3'))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
APP_ENV = os.environ.get('APP_ENV', 'development').lower()
COOKIE_SECURE = APP_ENV == 'production' or os.environ.get('COOKIE_SECURE') == '1'
SESSION_SECONDS = 60 * 60 * 24 * 30
PASSWORD_ROUNDS = 310_000
ATTEMPTS = {}
MAX_IMAGE_BYTES = 4 * 1024 * 1024
GEOCODER_LOCK = threading.Lock()
GEOCODER_LAST_REQUEST = 0.0
TRIP_COVER_IDS = (
    'alpine-lake',
    'ocean-coast',
    'mountain-peaks',
    'rolling-hills',
    'night-mountains',
    'lake-retreat',
    'desert-trail',
    'forest',
)

def connect():
    db = sqlite3.connect(DB_PATH, timeout=15)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys = ON')
    db.execute('PRAGMA busy_timeout = 15000')
    return db

def password_hash(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac('sha256', password.encode(), salt, PASSWORD_ROUNDS)
    return f'pbkdf2_sha256${PASSWORD_ROUNDS}${salt.hex()}${derived.hex()}'

def verify_password(password, encoded):
    try:
        algorithm, rounds, salt, expected = encoded.split('$')
        actual = hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), int(rounds)).hex()
        return algorithm == 'pbkdf2_sha256' and hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False

def send_email(recipient, subject, text):
    host=os.environ.get('SMTP_HOST'); user=os.environ.get('SMTP_USER'); password=os.environ.get('SMTP_PASSWORD')
    sender=os.environ.get('SMTP_FROM') or user
    if not all((host,user,password,sender)):
        if APP_ENV=='production': raise RuntimeError('Email delivery is not configured.')
        return False
    message=EmailMessage();message['From']=sender;message['To']=recipient;message['Subject']=subject;message.set_content(text)
    port=int(os.environ.get('SMTP_PORT','587'))
    if port==465:
        with smtplib.SMTP_SSL(host,port,timeout=20) as smtp:smtp.login(user,password);smtp.send_message(message)
    else:
        with smtplib.SMTP(host,port,timeout=20) as smtp:
            if os.environ.get('SMTP_STARTTLS','1')=='1':smtp.starttls()
            smtp.login(user,password);smtp.send_message(message)
    return True

def create_auth_link(db,user_id,purpose,request_origin=None,invite_code=None):
    raw=secrets.token_urlsafe(32);now=int(time.time());expiry=now+(60*60 if purpose=='verify_email' else 30*60)
    db.execute('DELETE FROM auth_tokens WHERE user_id=? AND purpose=?',(user_id,purpose))
    db.execute('INSERT INTO auth_tokens VALUES(?,?,?,?,?)',(hashlib.sha256(raw.encode()).hexdigest(),user_id,purpose,expiry,now))
    parameter='verify' if purpose=='verify_email' else 'reset'
    base=(os.environ.get('PUBLIC_URL') or request_origin or 'http://127.0.0.1:5173').rstrip('/')
    invite=str(invite_code or '').strip().upper()
    suffix=f'&invite={quote(invite)}' if purpose=='verify_email' and re.fullmatch(r'[A-Z0-9]{8,24}',invite) else ''
    return f'{base}/?{parameter}={quote(raw)}{suffix}'

def initialize():
    with connect() as db:
        db.executescript('''
        CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, is_guest INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS trips (id TEXT PRIMARY KEY, name TEXT NOT NULL, destination TEXT NOT NULL, start_date TEXT NOT NULL, days INTEGER NOT NULL DEFAULT 1, invite_code TEXT UNIQUE NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, cover TEXT NOT NULL DEFAULT 'alpine-lake', photo_id TEXT);
        CREATE TABLE IF NOT EXISTS members (trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT 'member', PRIMARY KEY(trip_id,user_id));
        CREATE TABLE IF NOT EXISTS uploaded_photos (id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE, mime_type TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS places (id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'Food & drink', cost INTEGER NOT NULL DEFAULT 0, day INTEGER NOT NULL DEFAULT 1, time TEXT NOT NULL DEFAULT '09:00', added_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, photo_id TEXT, latitude REAL, longitude REAL);
        CREATE TABLE IF NOT EXISTS routes (id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE, from_place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE, to_place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE, travel_minutes INTEGER NOT NULL, estimated_minutes INTEGER, distance_meters INTEGER, route_url TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(from_place_id,to_place_id));
        CREATE TABLE IF NOT EXISTS votes (place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, choice TEXT NOT NULL CHECK(choice IN ('yes','no')), created_at INTEGER NOT NULL, PRIMARY KEY(place_id,user_id));
        CREATE TABLE IF NOT EXISTS expenses (id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE, name TEXT NOT NULL, place TEXT NOT NULL DEFAULT '', day INTEGER NOT NULL DEFAULT 1, category TEXT NOT NULL, person TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0), created_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id), message TEXT NOT NULL, created_at INTEGER NOT NULL, place_id TEXT REFERENCES places(id) ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS auth_tokens (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, purpose TEXT NOT NULL CHECK(purpose IN ('verify_email','password_reset')), expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_members_user ON members(user_id,trip_id);
        CREATE INDEX IF NOT EXISTS idx_places_trip ON places(trip_id,day,created_at);
        CREATE INDEX IF NOT EXISTS idx_expenses_trip ON expenses(trip_id,created_at);
        CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
        ''')
        columns = {r['name'] for r in db.execute('PRAGMA table_info(users)')}
        if 'email' not in columns: db.execute('ALTER TABLE users ADD COLUMN email TEXT')
        if 'password_hash' not in columns: db.execute('ALTER TABLE users ADD COLUMN password_hash TEXT')
        if 'email_verified' not in columns: db.execute('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0')
        if 'is_guest' not in columns: db.execute('ALTER TABLE users ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0')
        trip_columns={r['name'] for r in db.execute('PRAGMA table_info(trips)')}
        if 'cover' not in trip_columns:
            db.execute("ALTER TABLE trips ADD COLUMN cover TEXT NOT NULL DEFAULT 'alpine-lake'")
            for row in db.execute('SELECT id FROM trips').fetchall():
                db.execute('UPDATE trips SET cover=? WHERE id=?',(secrets.choice(TRIP_COVER_IDS),row['id']))
        if 'photo_id' not in trip_columns: db.execute('ALTER TABLE trips ADD COLUMN photo_id TEXT')
        place_columns={r['name'] for r in db.execute('PRAGMA table_info(places)')}
        if 'time' not in place_columns: db.execute("ALTER TABLE places ADD COLUMN time TEXT NOT NULL DEFAULT '09:00'")
        if 'photo_id' not in place_columns: db.execute('ALTER TABLE places ADD COLUMN photo_id TEXT')
        if 'latitude' not in place_columns: db.execute('ALTER TABLE places ADD COLUMN latitude REAL')
        if 'longitude' not in place_columns: db.execute('ALTER TABLE places ADD COLUMN longitude REAL')
        comment_columns={r['name'] for r in db.execute('PRAGMA table_info(comments)')}
        if 'place_id' not in comment_columns: db.execute('ALTER TABLE comments ADD COLUMN place_id TEXT REFERENCES places(id) ON DELETE CASCADE')
        db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL')
        db.execute('UPDATE users SET email_verified=1 WHERE email_verified=0')
        db.execute('DELETE FROM sessions WHERE expires_at<?',(int(time.time()),))
        db.execute('DELETE FROM auth_tokens WHERE expires_at<?',(int(time.time()),))
        db.execute('''UPDATE trips SET days=MAX(days,
          COALESCE((SELECT MAX(day) FROM places WHERE places.trip_id=trips.id),1),
          COALESCE((SELECT MAX(day) FROM expenses WHERE expenses.trip_id=trips.id),1))''')

def user_json(row): return {'id':row['id'],'name':row['name'],'email':row['email'],'is_guest':bool(row['is_guest'])}

def trip_json(db, trip, current_user_id):
    people=db.execute('SELECT u.id,u.name,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.trip_id=? ORDER BY u.name',(trip['id'],)).fetchall()
    places=db.execute('''SELECT p.*,u.name AS added_by_name,
      COALESCE(SUM(CASE WHEN v.choice='yes' THEN 1 ELSE 0 END),0) AS yes_count,
      COALESCE(SUM(CASE WHEN v.choice='no' THEN 1 ELSE 0 END),0) AS no_count,
      (SELECT choice FROM votes WHERE place_id=p.id AND user_id=?) AS my_vote
      FROM places p JOIN users u ON u.id=p.added_by LEFT JOIN votes v ON v.place_id=p.id
      WHERE p.trip_id=? GROUP BY p.id ORDER BY p.day,p.time,p.created_at''',(current_user_id,trip['id'])).fetchall()
    expenses=db.execute('SELECT * FROM expenses WHERE trip_id=? ORDER BY created_at',(trip['id'],)).fetchall()
    comments=db.execute('SELECT c.id,c.message,c.created_at,c.place_id,c.user_id AS author_id,u.name AS person FROM comments c JOIN users u ON u.id=c.user_id WHERE c.trip_id=? ORDER BY c.created_at',(trip['id'],)).fetchall()
    routes=db.execute('SELECT * FROM routes WHERE trip_id=? ORDER BY created_at',(trip['id'],)).fetchall()
    trip_data=dict(trip);trip_data.pop('photo_id',None)
    trip_data['photo_url']=f"/api/trips/{trip['id']}/photo" if trip['photo_id'] else None
    place_data=[]
    for place in places:
        item=dict(place);item.pop('photo_id',None);item.pop('latitude',None);item.pop('longitude',None)
        item['photo_url']=f"/api/places/{place['id']}/photo" if place['photo_id'] else None
        place_data.append(item)
    return {**trip_data,'people':[dict(p) for p in people],'places':place_data,'expenses':[dict(e) for e in expenses],'comments':[dict(c) for c in comments],'routes':[dict(route) for route in routes]}

def decode_image_data_url(value):
    if not isinstance(value,str) or len(value)>MAX_IMAGE_BYTES*4//3+256:
        raise ValueError('Choose an image smaller than 4 MB.')
    match=re.fullmatch(r'data:(image/jpeg|image/png|image/webp);base64,([A-Za-z0-9+/]*={0,2})',value)
    if not match:raise ValueError('Use a JPG, PNG, or WebP image.')
    try:data=base64.b64decode(match.group(2),validate=True)
    except ValueError:raise ValueError('The selected image could not be read.')
    if not data or len(data)>MAX_IMAGE_BYTES:raise ValueError('Choose an image smaller than 4 MB.')
    mime=match.group(1)
    valid_signature={
        'image/jpeg':data.startswith(b'\xff\xd8\xff'),
        'image/png':data.startswith(b'\x89PNG\r\n\x1a\n'),
        'image/webp':len(data)>=12 and data[:4]==b'RIFF' and data[8:12]==b'WEBP',
    }
    if not valid_signature[mime]:raise ValueError('The image file does not match its format.')
    return mime,data

def store_uploaded_photo(db,trip_id,data_url):
    mime,data=decode_image_data_url(data_url)
    photo_id='photo-'+secrets.token_urlsafe(16)
    db.execute('INSERT INTO uploaded_photos(id,trip_id,mime_type,data,created_at) VALUES(?,?,?,?,?)',(photo_id,trip_id,mime,data,int(time.time())))
    return photo_id

def route_request(url):
    request=urllib.request.Request(url,headers={'User-Agent':'Sidequest/1.0 (+https://github.com/Yersin165/sidequest)','Accept':'application/json'})
    with urllib.request.urlopen(request,timeout=12) as response:
        return json.loads(response.read(2_000_000))

def geocode_place(db,place,destination):
    global GEOCODER_LAST_REQUEST
    if place['latitude'] is not None and place['longitude'] is not None:
        return float(place['latitude']),float(place['longitude'])
    query=quote(f"{place['name']} {destination}")
    url=f'https://photon.komoot.io/api/?limit=1&q={query}'
    with GEOCODER_LOCK:
        wait=1.1-(time.monotonic()-GEOCODER_LAST_REQUEST)
        if wait>0:time.sleep(wait)
        GEOCODER_LAST_REQUEST=time.monotonic()
        results=route_request(url)
    features=results.get('features',[])
    if not features:raise LookupError(f"Could not find {place['name']} on the map. Add a more specific place name.")
    longitude=float(features[0]['geometry']['coordinates'][0]);latitude=float(features[0]['geometry']['coordinates'][1])
    db.execute('UPDATE places SET latitude=?,longitude=? WHERE id=?',(latitude,longitude,place['id']))
    return latitude,longitude

class API(BaseHTTPRequestHandler):
    server_version='SidequestAPI'
    def log_message(self, fmt, *args):
        safe=list(args)
        if safe:
            request=str(safe[0]).split()
            if len(request)>1:request[1]=urlparse(request[1]).path;safe[0]=' '.join(request)
        print('[api] '+fmt%tuple(safe))
    def send_json(self,status,value,headers=None):
        body=json.dumps(value,ensure_ascii=False).encode()
        self.send_response(status); self.send_header('Content-Type','application/json; charset=utf-8'); self.send_header('Content-Length',str(len(body))); self.send_header('Cache-Control','no-store'); self.send_header('X-Content-Type-Options','nosniff'); self.send_header('X-Frame-Options','DENY'); self.send_header('Referrer-Policy','same-origin'); self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'")
        for key,val in (headers or {}).items(): self.send_header(key,val)
        self.end_headers(); self.wfile.write(body)
    def send_photo(self,photo):
        body=photo['data']
        self.send_response(200);self.send_header('Content-Type',photo['mime_type']);self.send_header('Content-Length',str(len(body)));self.send_header('X-Content-Type-Options','nosniff');self.send_header('Cache-Control','private, max-age=3600');self.end_headers();self.wfile.write(body)
    def serve_site(self,path):
        dist=ROOT/'dist'
        requested=unquote(path).lstrip('/')
        target=(dist/requested).resolve() if requested else (dist/'index.html')
        try: target.relative_to(dist.resolve())
        except ValueError:return self.send_json(404,{'error':'Not found.'})
        if not target.is_file(): target=dist/'index.html'
        if not target.is_file(): return self.send_json(503,{'error':'Website files are not built yet. Run npm run build first.'})
        body=target.read_bytes(); content_type=mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
        self.send_response(200);self.send_header('Content-Type',content_type);self.send_header('Content-Length',str(len(body)));self.send_header('X-Content-Type-Options','nosniff');self.send_header('X-Frame-Options','DENY');self.send_header('Referrer-Policy','same-origin');self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");self.send_header('Cache-Control','no-cache' if target.name=='index.html' else 'public, max-age=31536000, immutable');self.end_headers();self.wfile.write(body)
    def read_json(self,max_bytes=100_000):
        try: length=int(self.headers.get('Content-Length','0'))
        except ValueError: raise ValueError('Invalid request length.')
        if length>max_bytes: raise ValueError('Request is too large.')
        try: value=json.loads(self.rfile.read(length) or b'{}')
        except json.JSONDecodeError: raise ValueError('Request body must be valid JSON.')
        if not isinstance(value,dict): raise ValueError('Request body must be an object.')
        return value
    def origin_ok(self):
        origin=self.headers.get('Origin')
        if not origin: return APP_ENV!='production'
        parsed=urlparse(origin)
        if APP_ENV!='production' and parsed.scheme in ('http','https') and parsed.hostname in ('localhost','127.0.0.1','::1'):
            return True
        allowed=os.environ.get('SIDEQUEST_ALLOWED_ORIGINS')
        candidates={x.strip().rstrip('/') for x in allowed.split(',')} if allowed else {'http://127.0.0.1:5173','http://localhost:5173'}
        return origin.rstrip('/') in candidates
    def session_user(self,db):
        cookie=self.headers.get('Cookie','')
        token=next((part.strip()[len('sq_session='):] for part in cookie.split(';') if part.strip().startswith('sq_session=')),None)
        if not token:return None
        digest=hashlib.sha256(token.encode()).hexdigest()
        row=db.execute('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?',(digest,int(time.time()))).fetchone()
        return row
    def require_user(self,db):
        user=self.session_user(db)
        if not user:self.send_json(401,{'error':'Please sign in to continue.'});return None
        return user
    def rate_ok(self,scope,limit=8,period=300):
        now=time.time(); key=(self.client_address[0],scope)
        events=[t for t in ATTEMPTS.get(key,[]) if now-t<period]
        if len(events)>=limit: ATTEMPTS[key]=events;return False
        events.append(now);ATTEMPTS[key]=events;return True
    def set_session(self,db,user_id):
        raw=secrets.token_urlsafe(32); now=int(time.time())
        db.execute('INSERT INTO sessions VALUES(?,?,?,?)',(hashlib.sha256(raw.encode()).hexdigest(),user_id,now+SESSION_SECONDS,now))
        secure='; Secure' if COOKIE_SECURE else ''
        return {'Set-Cookie':f'sq_session={raw}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_SECONDS}{secure}'}
    def clear_session(self,db):
        cookie=self.headers.get('Cookie',''); token=next((p.strip()[len('sq_session='):] for p in cookie.split(';') if p.strip().startswith('sq_session=')),None)
        if token:db.execute('DELETE FROM sessions WHERE token_hash=?',(hashlib.sha256(token.encode()).hexdigest(),))
        secure='; Secure' if COOKIE_SECURE else ''
        return {'Set-Cookie':f'sq_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}'}
    def trip_member(self,db,trip_id,user_id):
        return db.execute('SELECT role FROM members WHERE trip_id=? AND user_id=?',(trip_id,user_id)).fetchone()
    def trip_organizer(self,db,trip_id,user_id):
        member=self.trip_member(db,trip_id,user_id)
        return bool(member and member['role']=='owner')
    def do_GET(self):
        parsed=urlparse(self.path);path=parsed.path.rstrip('/') or '/'
        if not path.startswith('/api/'): return self.serve_site(path)
        try:
            with connect() as db:
                if path=='/api/health': return self.send_json(200,{'ok':True,'database':'sqlite'})
                if path=='/api/auth/verify':
                    token=parse_qs(parsed.query).get('token',[''])[0]
                    digest=hashlib.sha256(token.encode()).hexdigest()
                    record=db.execute("SELECT u.id,u.email_verified FROM auth_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.purpose='verify_email' AND t.expires_at>?",(digest,int(time.time()))).fetchone()
                    if not record:return self.send_json(400,{'error':'This confirmation link is invalid or expired. Request a new one.'})
                    db.execute('UPDATE users SET email_verified=1 WHERE id=?',(record['id'],));db.execute('DELETE FROM auth_tokens WHERE token_hash=?',(digest,));headers=self.set_session(db,record['id'])
                    user=db.execute('SELECT * FROM users WHERE id=?',(record['id'],)).fetchone()
                    return self.send_json(200,{'user':user_json(user)},headers)
                if path=='/api/me':
                    user=self.require_user(db)
                    return self.send_json(200,{'user':user_json(user)}) if user else None
                parts=path.split('/')
                if len(parts)==5 and parts[1:3]==['api','trips'] and parts[4]=='photo':
                    trip_id=parts[3];user=self.require_user(db)
                    if not user:return
                    if not self.trip_member(db,trip_id,user['id']):return self.send_json(404,{'error':'Trip not found.'})
                    photo=db.execute('SELECT p.mime_type,p.data FROM trips t JOIN uploaded_photos p ON p.id=t.photo_id WHERE t.id=?',(trip_id,)).fetchone()
                    if not photo:return self.send_json(404,{'error':'Trip photo not found.'})
                    return self.send_photo(photo)
                if len(parts)==5 and parts[1:3]==['api','places'] and parts[4]=='photo':
                    place_id=parts[3];user=self.require_user(db)
                    if not user:return
                    place=db.execute('SELECT trip_id FROM places WHERE id=?',(place_id,)).fetchone()
                    if not place or not self.trip_member(db,place['trip_id'],user['id']):return self.send_json(404,{'error':'Place not found.'})
                    photo=db.execute('SELECT mime_type,data FROM places p JOIN uploaded_photos u ON u.id=p.photo_id WHERE p.id=?',(place_id,)).fetchone()
                    if not photo:return self.send_json(404,{'error':'Place photo not found.'})
                    return self.send_photo(photo)
                if len(parts)==5 and parts[1:3]==['api','trips'] and parts[4]=='route-estimate':
                    user=self.require_user(db)
                    if not user:return
                    trip_id=parts[3]
                    if not self.trip_member(db,trip_id,user['id']):return self.send_json(404,{'error':'Trip not found.'})
                    if not self.trip_organizer(db,trip_id,user['id']):return self.send_json(403,{'error':'Only the trip organizer can create a route.'})
                    query=parse_qs(parsed.query);from_id=query.get('from',[''])[0];to_id=query.get('to',[''])[0]
                    route_places=db.execute('SELECT * FROM places WHERE trip_id=? AND id IN (?,?)',(trip_id,from_id,to_id)).fetchall()
                    if len(route_places)!=2 or from_id==to_id:return self.send_json(400,{'error':'Choose two different stops in this trip.'})
                    by_id={place['id']:place for place in route_places};origin=by_id.get(from_id);destination=by_id.get(to_id)
                    if not origin or not destination or origin['day']!=destination['day']:return self.send_json(400,{'error':'A route must connect stops on the same day.'})
                    trip=db.execute('SELECT destination FROM trips WHERE id=?',(trip_id,)).fetchone()
                    try:
                        origin_coords=geocode_place(db,origin,trip['destination'])
                        destination_coords=geocode_place(db,destination,trip['destination'])
                        coordinates=f'{origin_coords[1]},{origin_coords[0]};{destination_coords[1]},{destination_coords[0]}'
                        result=route_request(f'https://router.project-osrm.org/route/v1/driving/{coordinates}?overview=false')
                    except LookupError as error:return self.send_json(422,{'error':str(error)})
                    except (urllib.error.URLError,urllib.error.HTTPError,TimeoutError,KeyError,TypeError,ValueError,json.JSONDecodeError) as error:
                        print(f'[routing] estimate failed: {type(error).__name__}')
                        return self.send_json(502,{'error':'The map service could not estimate this route. You can still enter the travel time manually.'})
                    if result.get('code')!='Ok' or not result.get('routes'):return self.send_json(422,{'error':'The map service could not find a drivable route between these stops.'})
                    route=result['routes'][0]
                    return self.send_json(200,{'estimate':{'minutes':max(1,math.ceil(route['duration']/60)),'distance_meters':round(route['distance'])}})
                user=self.require_user(db)
                if not user:return
                if path=='/api/trips':
                    trips=db.execute('SELECT t.* FROM trips t JOIN members m ON m.trip_id=t.id WHERE m.user_id=? ORDER BY t.created_at DESC',(user['id'],)).fetchall()
                    return self.send_json(200,{'trips':[trip_json(db,t,user['id']) for t in trips]})
                if path.startswith('/api/trips/'):
                    parts=path.split('/'); trip_id=parts[3] if len(parts)>3 else ''
                    if not self.trip_member(db,trip_id,user['id']):return self.send_json(404,{'error':'Trip not found.'})
                    trip=db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone()
                    return self.send_json(200,{'trip':trip_json(db,trip,user['id'])})
                return self.send_json(404,{'error':'Route not found.'})
        except Exception:return self.send_json(500,{'error':'The server could not load this data.'})
    def do_POST(self):
        path=urlparse(self.path).path.rstrip('/') or '/'
        if not self.origin_ok():return self.send_json(403,{'error':'Request origin is not allowed.'})
        if path in ('/api/auth/guest','/api/auth/login','/api/auth/register','/api/auth/account','/api/auth/forgot-password','/api/auth/resend-verification') and not self.rate_ok(path,limit=5):return self.send_json(429,{'error':'Too many attempts. Please wait a few minutes and try again.'})
        try:body=self.read_json(max_bytes=6_000_000 if path.endswith(('/places','/photo')) else 100_000)
        except ValueError as error:return self.send_json(400,{'error':str(error)})
        try:
            with connect() as db:
                now=int(time.time())
                if path=='/api/auth/account':
                    user=self.require_user(db)
                    if not user:return
                    if user['is_guest'] or not user['password_hash']:return self.send_json(403,{'error':'Create an account before changing account settings.'})
                    name=str(body.get('name','')).strip();email=str(body.get('email','')).strip().lower()
                    current_password=str(body.get('currentPassword',''));new_password=str(body.get('newPassword',''))
                    if len(name)<2 or len(name)>80:return self.send_json(400,{'error':'Name must be 2–80 characters.'})
                    if len(email)>254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email):return self.send_json(400,{'error':'Enter a valid email address.'})
                    if new_password and (len(new_password)<12 or len(new_password)>128):return self.send_json(400,{'error':'Use a new password between 12 and 128 characters.'})
                    if not verify_password(current_password,user['password_hash']):return self.send_json(403,{'error':'Your current password is incorrect.'})
                    email_owner=db.execute('SELECT id FROM users WHERE email=? AND id<>?',(email,user['id'])).fetchone()
                    if email_owner:return self.send_json(409,{'error':'An account with that email already exists.'})
                    password_changed=bool(new_password)
                    sensitive_change=email!=user['email'] or password_changed
                    updated_hash=password_hash(new_password) if password_changed else user['password_hash']
                    db.execute('UPDATE users SET name=?,email=?,password_hash=? WHERE id=?',(name,email,updated_hash,user['id']))
                    if name!=user['name']:
                        db.execute('UPDATE expenses SET person=? WHERE person=? AND trip_id IN (SELECT trip_id FROM members WHERE user_id=?)',(name,user['name'],user['id']))
                    if sensitive_change:
                        db.execute('DELETE FROM auth_tokens WHERE user_id=?',(user['id'],))
                        db.execute('DELETE FROM sessions WHERE user_id=?',(user['id'],))
                    headers=self.set_session(db,user['id']) if sensitive_change else None
                    updated_user=db.execute('SELECT * FROM users WHERE id=?',(user['id'],)).fetchone()
                    return self.send_json(200,{'user':user_json(updated_user)},headers)
                if path=='/api/auth/guest':
                    uid='guest-'+secrets.token_urlsafe(12)
                    db.execute('INSERT INTO users(id,name,created_at,is_guest) VALUES(?,?,?,1)',(uid,'Guest',now))
                    headers=self.set_session(db,uid)
                    return self.send_json(201,{'user':user_json(db.execute('SELECT * FROM users WHERE id=?',(uid,)).fetchone())},headers)
                if path=='/api/auth/register':
                    name=str(body.get('name','')).strip(); email=str(body.get('email','')).strip().lower(); password=str(body.get('password',''))
                    if len(name)<2 or len(name)>80:return self.send_json(400,{'error':'Name must be 2–80 characters.'})
                    if len(email)>254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email):return self.send_json(400,{'error':'Enter a valid email address.'})
                    if len(password)<12 or len(password)>128:return self.send_json(400,{'error':'Use a password between 12 and 128 characters.'})
                    if db.execute('SELECT 1 FROM users WHERE email=?',(email,)).fetchone():return self.send_json(409,{'error':'An account with that email already exists.'})
                    current_user=self.session_user(db)
                    if current_user and current_user['is_guest']:
                        uid=current_user['id']
                        db.execute('UPDATE users SET name=?,email=?,password_hash=?,email_verified=1,is_guest=0 WHERE id=?',(name,email,password_hash(password),uid))
                        db.execute('UPDATE expenses SET person=? WHERE person=? AND trip_id IN (SELECT trip_id FROM members WHERE user_id=?)',(name,current_user['name'],uid))
                    else:
                        uid='user-'+secrets.token_urlsafe(12)
                        db.execute('INSERT INTO users(id,name,email,password_hash,email_verified,created_at,is_guest) VALUES(?,?,?,?,?,?,0)',(uid,name,email,password_hash(password),1,now))
                    headers=self.set_session(db,uid)
                    return self.send_json(201,{'user':user_json(db.execute('SELECT * FROM users WHERE id=?',(uid,)).fetchone())},headers)
                if path=='/api/auth/login':
                    email=str(body.get('email','')).strip().lower(); password=str(body.get('password',''))
                    account=db.execute('SELECT * FROM users WHERE email=?',(email,)).fetchone()
                    if not account or not account['password_hash'] or not verify_password(password,account['password_hash']):return self.send_json(401,{'error':'Email or password is incorrect.'})
                    if not account['email_verified']:
                        db.execute('UPDATE users SET email_verified=1 WHERE id=?',(account['id'],))
                        account=db.execute('SELECT * FROM users WHERE id=?',(account['id'],)).fetchone()
                    db.execute('DELETE FROM sessions WHERE expires_at<?',(now,)); headers=self.set_session(db,account['id'])
                    return self.send_json(200,{'user':user_json(account)},headers)
                if path=='/api/auth/forgot-password':
                    email=str(body.get('email','')).strip().lower();account=db.execute('SELECT id,email FROM users WHERE email=? AND email_verified=1',(email,)).fetchone()
                    payload={'message':'If that verified email has an account, a password reset link is on its way.'}
                    if account:
                        link=create_auth_link(db,account['id'],'password_reset',self.headers.get('Origin'))
                        try:sent=send_email(account['email'],'Reset your Sidequest password',f'Reset your Sidequest password within 30 minutes:\n\n{link}\n\nIf you did not ask for this, ignore this message.\n')
                        except Exception:
                            print('[mail] password reset delivery failed')
                            return self.send_json(200,payload)
                        if not sent:payload['reset_url']=link
                    return self.send_json(200,payload)
                if path=='/api/auth/reset-password':
                    token=str(body.get('token',''));password=str(body.get('password',''))
                    if len(password)<12 or len(password)>128:return self.send_json(400,{'error':'Use a password between 12 and 128 characters.'})
                    digest=hashlib.sha256(token.encode()).hexdigest()
                    record=db.execute("SELECT user_id FROM auth_tokens WHERE token_hash=? AND purpose='password_reset' AND expires_at>?",(digest,now)).fetchone()
                    if not record:return self.send_json(400,{'error':'This reset link is invalid or expired. Request a new one.'})
                    db.execute('UPDATE users SET password_hash=? WHERE id=?',(password_hash(password),record['user_id']));db.execute('DELETE FROM auth_tokens WHERE user_id=?',(record['user_id'],));db.execute('DELETE FROM sessions WHERE user_id=?',(record['user_id'],))
                    return self.send_json(200,{'message':'Password updated. You can sign in now.'})
                if path=='/api/auth/resend-verification':
                    email=str(body.get('email','')).strip().lower();account=db.execute('SELECT id,email FROM users WHERE email=? AND email_verified=0',(email,)).fetchone()
                    payload={'message':'If that account needs confirmation, a new link is on its way.'}
                    if account:
                        link=create_auth_link(db,account['id'],'verify_email',self.headers.get('Origin'),body.get('invite'))
                        try:sent=send_email(account['email'],'Confirm your Sidequest email',f'Confirm your email within one hour:\n\n{link}\n')
                        except Exception:
                            print('[mail] email confirmation delivery failed')
                            return self.send_json(200,payload)
                        if not sent:payload['verification_url']=link
                    return self.send_json(200,payload)
                if path=='/api/auth/logout':
                    headers=self.clear_session(db);return self.send_json(200,{'ok':True},headers)
                user=self.require_user(db)
                if not user:return
                if path=='/api/trips':
                    name=str(body.get('name','')).strip(); destination=str(body.get('destination','')).strip(); start=str(body.get('startDate','')).strip()
                    if not name or len(name)>100 or not destination or len(destination)>100 or not re.fullmatch(r'\d{4}-\d{2}-\d{2}',start):return self.send_json(400,{'error':'Trip name, destination, and a valid start date are required.'})
                    days=int(body.get('days',1))
                    if not 1<=days<=9999:return self.send_json(400,{'error':'A trip must have between 1 and 9,999 days.'})
                    trip_id='trip-'+secrets.token_urlsafe(12); code=secrets.token_urlsafe(8).replace('-','').replace('_','').upper();cover=secrets.choice(TRIP_COVER_IDS)
                    db.execute('INSERT INTO trips(id,name,destination,start_date,days,invite_code,owner_id,created_at,cover) VALUES(?,?,?,?,?,?,?,?,?)',(trip_id,name,destination,start,days,code,user['id'],now,cover));db.execute("INSERT INTO members VALUES(?,?, 'owner')",(trip_id,user['id']))
                    return self.send_json(201,{'trip':trip_json(db,db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone(),user['id'])})
                if path=='/api/join':
                    code=str(body.get('code','')).strip().upper(); trip=db.execute('SELECT * FROM trips WHERE invite_code=?',(code,)).fetchone()
                    if not trip:return self.send_json(404,{'error':'That invite code was not found.'})
                    db.execute("INSERT OR IGNORE INTO members VALUES(?,?, 'member')",(trip['id'],user['id']))
                    return self.send_json(200,{'trip':trip_json(db,trip,user['id'])})
                parts=path.split('/')
                if len(parts)==5 and parts[1:3]==['api','trips'] and parts[4]=='photo':
                    trip_id=parts[3]
                    member=self.trip_member(db,trip_id,user['id'])
                    if not member:return self.send_json(404,{'error':'Trip not found.'})
                    if not self.trip_organizer(db,trip_id,user['id']):return self.send_json(403,{'error':'Only the trip organizer can change this photo.'})
                    try:photo_id=store_uploaded_photo(db,trip_id,body.get('dataUrl'))
                    except ValueError as error:return self.send_json(400,{'error':str(error)})
                    trip=db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone()
                    if trip['photo_id']:db.execute('DELETE FROM uploaded_photos WHERE id=?',(trip['photo_id'],))
                    db.execute('UPDATE trips SET photo_id=? WHERE id=?',(photo_id,trip_id))
                    return self.send_json(200,{'trip':trip_json(db,db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone(),user['id'])})
                if len(parts)>=5 and parts[1:3]==['api','trips']:
                    trip_id=parts[3]
                    if not self.trip_member(db,trip_id,user['id']):return self.send_json(404,{'error':'Trip not found.'})
                    trip_record=db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone()
                    if parts[4]=='days':
                        if trip_record['days']>=9999:return self.send_json(400,{'error':'This trip has reached the maximum supported length.'})
                        db.execute('UPDATE trips SET days=days+1 WHERE id=?',(trip_id,))
                    elif parts[4]=='places':
                        name=str(body.get('name','')).strip(); note=str(body.get('note','')).strip();category=str(body.get('category','Food & drink')).strip();cost=int(body.get('cost') or 0);day=int(body.get('day') or 1);at=str(body.get('time','09:00'))
                        if not name or len(name)>120 or len(note)>500 or cost<0 or cost>100_000_000 or not 1<=day<=trip_record['days'] or not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d',at):return self.send_json(400,{'error':'Check the place name, time, trip day, and cost.'})
                        try:photo_id=store_uploaded_photo(db,trip_id,body['photoDataUrl']) if body.get('photoDataUrl') else None
                        except ValueError as error:return self.send_json(400,{'error':str(error)})
                        pid='place-'+secrets.token_urlsafe(9);db.execute('INSERT INTO places(id,trip_id,name,note,category,cost,day,time,added_by,created_at,photo_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)',(pid,trip_id,name,note,category[:40],cost,day,at,user['id'],now,photo_id))
                    elif parts[4]=='expenses':
                        name=str(body.get('name','')).strip();amount=int(body.get('amount') or 0);day=int(body.get('day') or 1);person=str(body.get('person','')).strip()
                        member=db.execute('SELECT 1 FROM members m JOIN users u ON u.id=m.user_id WHERE m.trip_id=? AND u.name=?',(trip_id,person)).fetchone()
                        if not name or len(name)>120 or amount<1 or amount>100_000_000 or not 1<=day<=trip_record['days'] or not member:return self.send_json(400,{'error':'Check the expense details and choose a trip member who paid.'})
                        eid='expense-'+secrets.token_urlsafe(9);db.execute('INSERT INTO expenses VALUES(?,?,?,?,?,?,?,?,?)',(eid,trip_id,name,str(body.get('place','Trip expense'))[:120],day,str(body.get('category','Other'))[:40],person,amount,now))
                    elif parts[4]=='comments':
                        message=str(body.get('message','')).strip()
                        if not message or len(message)>1000:return self.send_json(400,{'error':'Enter a message under 1,000 characters.'})
                        place_id=str(body.get('placeId') or '').strip() or None
                        if place_id and not db.execute('SELECT 1 FROM places WHERE id=? AND trip_id=?',(place_id,trip_id)).fetchone():return self.send_json(404,{'error':'That place is not part of this trip.'})
                        db.execute('INSERT INTO comments(id,trip_id,user_id,message,created_at,place_id) VALUES(?,?,?,?,?,?)',('comment-'+secrets.token_urlsafe(9),trip_id,user['id'],message,now,place_id))
                    else:return self.send_json(404,{'error':'Route not found.'})
                    trip=db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone()
                    return self.send_json(201,{'trip':trip_json(db,trip,user['id'])})
                return self.send_json(404,{'error':'Route not found.'})
        except (ValueError,TypeError,OverflowError):return self.send_json(400,{'error':'Please check the information and try again.'})
        except sqlite3.IntegrityError:return self.send_json(400,{'error':'That change conflicts with the saved trip data.'})
        except Exception:return self.send_json(500,{'error':'The server could not save this change.'})
    def do_PUT(self):
        if not self.origin_ok():return self.send_json(403,{'error':'Request origin is not allowed.'})
        parts=urlparse(self.path).path.strip('/').split('/')
        is_vote=len(parts)==4 and parts[:2]==['api','places'] and parts[3]=='vote'
        is_trip=len(parts)==3 and parts[:2]==['api','trips']
        is_place=len(parts)==3 and parts[:2]==['api','places']
        is_route=len(parts)==4 and parts[:2]==['api','trips'] and parts[3]=='routes'
        if not (is_vote or is_trip or is_place or is_route):return self.send_json(404,{'error':'Route not found.'})
        try:body=self.read_json(max_bytes=6_000_000 if is_place else 100_000)
        except ValueError as error:return self.send_json(400,{'error':str(error)})
        try:
            with connect() as db:
                user=self.require_user(db)
                if not user:return
                if is_trip:
                    trip_id=parts[2]
                    member=self.trip_member(db,trip_id,user['id'])
                    if not member:return self.send_json(404,{'error':'Trip not found.'})
                    if not self.trip_organizer(db,trip_id,user['id']):return self.send_json(403,{'error':'Only the trip organizer can edit this trip.'})
                    trip=db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone()
                    name=str(body.get('name','')).strip();destination=str(body.get('destination','')).strip();start=str(body.get('startDate','')).strip()
                    try:days=int(body.get('days',trip['days']))
                    except (ValueError,TypeError,OverflowError):return self.send_json(400,{'error':'Choose a valid trip length.'})
                    cover=str(body.get('cover',trip['cover'])).strip()
                    if not name or len(name)>100 or not destination or len(destination)>100 or not re.fullmatch(r'\d{4}-\d{2}-\d{2}',start) or not 1<=days<=9999 or cover not in TRIP_COVER_IDS:
                        return self.send_json(400,{'error':'Check the trip name, destination, date, duration, and photo.'})
                    latest_day=max(
                        db.execute('SELECT COALESCE(MAX(day),1) FROM places WHERE trip_id=?',(trip_id,)).fetchone()[0],
                        db.execute('SELECT COALESCE(MAX(day),1) FROM expenses WHERE trip_id=?',(trip_id,)).fetchone()[0],
                    )
                    if days<latest_day:return self.send_json(400,{'error':f'This trip has items scheduled through Day {latest_day}. Move or remove them before shortening the trip.'})
                    clear_photo=body.get('clearPhoto') is True
                    old_photo_id=trip['photo_id'] if clear_photo else None
                    db.execute('UPDATE trips SET name=?,destination=?,start_date=?,days=?,cover=?,photo_id=CASE WHEN ? THEN NULL ELSE photo_id END WHERE id=?',(name,destination,start,days,cover,int(clear_photo),trip_id))
                    if old_photo_id:db.execute('DELETE FROM uploaded_photos WHERE id=?',(old_photo_id,))
                    if destination!=trip['destination']:db.execute('UPDATE places SET latitude=NULL,longitude=NULL WHERE trip_id=?',(trip_id,))
                    return self.send_json(200,{'trip':trip_json(db,db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone(),user['id'])})
                if is_place:
                    place=db.execute('SELECT * FROM places WHERE id=?',(parts[2],)).fetchone()
                    if not place or not self.trip_member(db,place['trip_id'],user['id']):return self.send_json(404,{'error':'Place not found.'})
                    if not self.trip_organizer(db,place['trip_id'],user['id']):return self.send_json(403,{'error':'Only the trip organizer can edit itinerary stops.'})
                    trip=db.execute('SELECT * FROM trips WHERE id=?',(place['trip_id'],)).fetchone()
                    name=str(body.get('name','')).strip();note=str(body.get('note','')).strip();category=str(body.get('category','')).strip()
                    try:cost=int(body.get('cost') or 0);day=int(body.get('day') or 1)
                    except (ValueError,TypeError,OverflowError):return self.send_json(400,{'error':'Check the place name, time, trip day, and cost.'})
                    at=str(body.get('time',''))
                    if not name or len(name)>120 or len(note)>500 or not category or len(category)>40 or cost<0 or cost>100_000_000 or not 1<=day<=trip['days'] or not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d',at):
                        return self.send_json(400,{'error':'Check the place name, time, trip day, and cost.'})
                    try:photo_id=store_uploaded_photo(db,place['trip_id'],body['photoDataUrl']) if body.get('photoDataUrl') else place['photo_id']
                    except ValueError as error:return self.send_json(400,{'error':str(error)})
                    db.execute('UPDATE places SET name=?,note=?,category=?,cost=?,day=?,time=?,photo_id=?,latitude=CASE WHEN name<>? THEN NULL ELSE latitude END,longitude=CASE WHEN name<>? THEN NULL ELSE longitude END WHERE id=?',(name,note,category,cost,day,at,photo_id,name,name,place['id']))
                    if place['photo_id'] and photo_id!=place['photo_id']:db.execute('DELETE FROM uploaded_photos WHERE id=?',(place['photo_id'],))
                    return self.send_json(200,{'trip':trip_json(db,db.execute('SELECT * FROM trips WHERE id=?',(place['trip_id'],)).fetchone(),user['id'])})
                if is_route:
                    trip_id=parts[2]
                    member=self.trip_member(db,trip_id,user['id'])
                    if not member:return self.send_json(404,{'error':'Trip not found.'})
                    if not self.trip_organizer(db,trip_id,user['id']):return self.send_json(403,{'error':'Only the trip organizer can create a route.'})
                    from_id=str(body.get('fromPlaceId',''));to_id=str(body.get('toPlaceId',''))
                    origin=db.execute('SELECT * FROM places WHERE id=? AND trip_id=?',(from_id,trip_id)).fetchone()
                    destination=db.execute('SELECT * FROM places WHERE id=? AND trip_id=?',(to_id,trip_id)).fetchone()
                    if not origin or not destination or from_id==to_id or origin['day']!=destination['day']:return self.send_json(400,{'error':'Choose two different stops on the same trip day.'})
                    try:
                        travel_minutes=int(body.get('travelMinutes'))
                        estimated_minutes=int(body['estimatedMinutes']) if body.get('estimatedMinutes') is not None else None
                        distance_meters=int(body['distanceMeters']) if body.get('distanceMeters') is not None else None
                    except (ValueError,TypeError,OverflowError):return self.send_json(400,{'error':'Enter a valid travel time.'})
                    if not 1<=travel_minutes<=1440 or (estimated_minutes is not None and not 1<=estimated_minutes<=1440) or (distance_meters is not None and not 0<=distance_meters<=100_000_000):
                        return self.send_json(400,{'error':'Travel time must be between 1 minute and 24 hours.'})
                    if origin['latitude'] is not None and destination['latitude'] is not None:
                        points=f"{origin['latitude']},{origin['longitude']};{destination['latitude']},{destination['longitude']}"
                        route_url='https://www.openstreetmap.org/directions?'+urlencode({'engine':'fossgis_osrm_car','route':points})
                    else:
                        trip_destination=db.execute('SELECT destination FROM trips WHERE id=?',(trip_id,)).fetchone()['destination']
                        route_url='https://www.google.com/maps/dir/?'+urlencode({'api':1,'origin':f"{origin['name']}, {trip_destination}",'destination':f"{destination['name']}, {trip_destination}",'travelmode':'driving'})
                    db.execute('''INSERT INTO routes(id,trip_id,from_place_id,to_place_id,travel_minutes,estimated_minutes,distance_meters,route_url,created_at)
                      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(from_place_id,to_place_id) DO UPDATE SET
                      travel_minutes=excluded.travel_minutes,estimated_minutes=excluded.estimated_minutes,distance_meters=excluded.distance_meters,route_url=excluded.route_url,created_at=excluded.created_at''',
                      ('route-'+secrets.token_urlsafe(10),trip_id,from_id,to_id,travel_minutes,estimated_minutes,distance_meters,route_url,int(time.time())))
                    return self.send_json(200,{'trip':trip_json(db,db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone(),user['id'])})
                if body.get('choice') not in ('yes','no'):return self.send_json(400,{'error':'Vote must be yes or no.'})
                place=db.execute('SELECT trip_id FROM places WHERE id=?',(parts[2],)).fetchone()
                if not place or not self.trip_member(db,place['trip_id'],user['id']):return self.send_json(404,{'error':'Place not found.'})
                db.execute('INSERT INTO votes VALUES(?,?,?,?) ON CONFLICT(place_id,user_id) DO UPDATE SET choice=excluded.choice,created_at=excluded.created_at',(parts[2],user['id'],body['choice'],int(time.time())))
                trip=db.execute('SELECT * FROM trips WHERE id=?',(place['trip_id'],)).fetchone()
                return self.send_json(200,{'trip':trip_json(db,trip,user['id'])})
        except Exception:return self.send_json(500,{'error':'The server could not save this change.'})

    def do_DELETE(self):
        if not self.origin_ok():return self.send_json(403,{'error':'Request origin is not allowed.'})
        parts=urlparse(self.path).path.strip('/').split('/')
        is_trip_photo=len(parts)==4 and parts[:2]==['api','trips'] and parts[3]=='photo'
        is_place_photo=len(parts)==4 and parts[:2]==['api','places'] and parts[3]=='photo'
        is_trip=len(parts)==3 and parts[:2]==['api','trips']
        is_place=len(parts)==3 and parts[:2]==['api','places']
        is_comment=len(parts)==3 and parts[:2]==['api','comments']
        if not (is_trip_photo or is_place_photo or is_trip or is_place or is_comment):return self.send_json(404,{'error':'Route not found.'})
        try:
            with connect() as db:
                user=self.require_user(db)
                if not user:return
                if is_trip_photo:
                    trip_id=parts[2];member=self.trip_member(db,trip_id,user['id'])
                    if not member:return self.send_json(404,{'error':'Trip not found.'})
                    if not self.trip_organizer(db,trip_id,user['id']):return self.send_json(403,{'error':'Only the trip organizer can remove this photo.'})
                    trip=db.execute('SELECT photo_id FROM trips WHERE id=?',(trip_id,)).fetchone()
                    if trip['photo_id']:db.execute('DELETE FROM uploaded_photos WHERE id=?',(trip['photo_id'],))
                    db.execute('UPDATE trips SET photo_id=NULL WHERE id=?',(trip_id,))
                    return self.send_json(200,{'trip':trip_json(db,db.execute('SELECT * FROM trips WHERE id=?',(trip_id,)).fetchone(),user['id'])})
                if is_place_photo:
                    place_id=parts[2];place=db.execute('SELECT trip_id,photo_id FROM places WHERE id=?',(place_id,)).fetchone()
                    if not place or not self.trip_member(db,place['trip_id'],user['id']):return self.send_json(404,{'error':'Place not found.'})
                    if not self.trip_organizer(db,place['trip_id'],user['id']):return self.send_json(403,{'error':'Only the trip organizer can remove this photo.'})
                    if place['photo_id']:db.execute('DELETE FROM uploaded_photos WHERE id=?',(place['photo_id'],))
                    db.execute('UPDATE places SET photo_id=NULL WHERE id=?',(place_id,))
                    trip=db.execute('SELECT * FROM trips WHERE id=?',(place['trip_id'],)).fetchone()
                    return self.send_json(200,{'trip':trip_json(db,trip,user['id'])})
                if is_trip:
                    trip_id=parts[2]
                    member=self.trip_member(db,trip_id,user['id'])
                    if not member:return self.send_json(404,{'error':'Trip not found.'})
                    if not self.trip_organizer(db,trip_id,user['id']):return self.send_json(403,{'error':'Only the trip organizer can delete this trip.'})
                    db.execute('DELETE FROM trips WHERE id=?',(trip_id,))
                    return self.send_json(200,{'deletedTripId':trip_id})
                if is_place:
                    place=db.execute('SELECT id,trip_id,photo_id FROM places WHERE id=?',(parts[2],)).fetchone()
                    if not place or not self.trip_member(db,place['trip_id'],user['id']):return self.send_json(404,{'error':'Place not found.'})
                    if not self.trip_organizer(db,place['trip_id'],user['id']):return self.send_json(403,{'error':'Only the trip organizer can delete itinerary stops.'})
                    if place['photo_id']:db.execute('DELETE FROM uploaded_photos WHERE id=?',(place['photo_id'],))
                    db.execute('DELETE FROM places WHERE id=?',(place['id'],))
                    trip=db.execute('SELECT * FROM trips WHERE id=?',(place['trip_id'],)).fetchone()
                    return self.send_json(200,{'trip':trip_json(db,trip,user['id'])})
                comment=db.execute('SELECT id,trip_id,user_id FROM comments WHERE id=?',(parts[2],)).fetchone()
                if not comment or not self.trip_member(db,comment['trip_id'],user['id']):return self.send_json(404,{'error':'Comment not found.'})
                if comment['user_id']!=user['id']:return self.send_json(403,{'error':'You can only delete your own comments.'})
                db.execute('DELETE FROM comments WHERE id=?',(comment['id'],))
                trip=db.execute('SELECT * FROM trips WHERE id=?',(comment['trip_id'],)).fetchone()
                return self.send_json(200,{'trip':trip_json(db,trip,user['id'])})
        except Exception:return self.send_json(500,{'error':'The server could not delete this item.'})

if __name__=='__main__':
    if APP_ENV=='production':
        required=('PUBLIC_URL','SIDEQUEST_ALLOWED_ORIGINS')
        missing=[key for key in required if not os.environ.get(key)]
        if missing:raise SystemExit('Production setup is missing required environment values: '+', '.join(missing))
        if not os.environ['PUBLIC_URL'].startswith('https://'):raise SystemExit('PUBLIC_URL must use HTTPS in production.')
        if os.environ.get('SMTP_HOST') and int(os.environ.get('SMTP_PORT','587'))!=465 and os.environ.get('SMTP_STARTTLS','1')!='1':raise SystemExit('Production email must use TLS (SMTP port 465 or SMTP_STARTTLS=1).')
    initialize()
    port=int(os.environ.get('PORT','8000'));host=os.environ.get('HOST','127.0.0.1')
    print(f'Sidequest server ready at http://{host}:{port} · database: {DB_PATH}')
    ThreadingHTTPServer((host,port),API).serve_forever()
